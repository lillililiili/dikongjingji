package com.lowaltitude.inspection.support.application;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.identity.domain.IdentityAccountStatus;
import com.lowaltitude.inspection.support.application.SupportException.Error;
import com.lowaltitude.inspection.support.infrastructure.persistence.PlatformReceptionMapper;
import com.lowaltitude.inspection.support.infrastructure.persistence.SupportMapper;
import com.lowaltitude.inspection.support.infrastructure.persistence.SupportMapper.ConversationRow;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;

/** 一个活动接待只有一个负责人。会话归属、分配顺序和审计在同一数据库事务中提交。 */
public class PlatformReceptionService {
    static final String END_MESSAGE = "本次接待已结束。如仍需帮助，可以在这里继续留言。";
    private final PlatformReceptionMapper reception;
    private final SupportMapper conversations;
    private final IdentityAccountPort identities;
    private final SupportPorts.Profiles profiles;
    private final SupportPorts.Notifier notifier;
    private final int heartbeatSeconds;
    private final int leaseSeconds;

    PlatformReceptionService(PlatformReceptionMapper reception, SupportMapper conversations, IdentityAccountPort identities,
                             SupportPorts.Profiles profiles, SupportPorts.Notifier notifier,
                             int heartbeatSeconds, int leaseSeconds) {
        if (heartbeatSeconds < 1 || leaseSeconds <= heartbeatSeconds) {
            throw new IllegalArgumentException("reception lease must exceed a positive heartbeat interval");
        }
        this.reception = reception;
        this.conversations = conversations;
        this.identities = identities;
        this.profiles = profiles;
        this.notifier = notifier;
        this.heartbeatSeconds = heartbeatSeconds;
        this.leaseSeconds = leaseSeconds;
    }

    public record Presence(UUID operatorId, boolean accepting, int heartbeatSeconds) {}
    public record Agent(UUID operatorId, String displayName, long activeCount) {}

    public Presence presence(UUID operatorId) {
        return new Presence(operatorId, reception.online(operatorId), heartbeatSeconds);
    }

    @Transactional
    public Presence setAccepting(UUID operatorId, boolean accepting) {
        lockDispatch();
        if (accepting) {
            if (!eligible(operatorId)) throw new SupportException(Error.FORBIDDEN);
            String name = profiles.displayName(operatorId).orElseThrow(() -> new SupportException(Error.FORBIDDEN));
            reception.setPresence(operatorId, name, true, leaseSeconds);
        } else {
            reception.stop(operatorId);
        }
        dispatch();
        return presence(operatorId);
    }

    @Transactional
    public Presence heartbeat(UUID operatorId) {
        // Conditional update cannot revive an expired lease or a shift ended by another tab.
        return new Presence(operatorId, reception.renew(operatorId, leaseSeconds) == 1, heartbeatSeconds);
    }

    @Transactional(readOnly = true)
    public List<Agent> targets(UUID excludeId) {
        return reception.onlineAgents().stream()
                .filter(a -> !a.operatorId().equals(excludeId) && eligible(a.operatorId())).toList();
    }

    private boolean eligible(UUID id) {
        return identities.findBySubjectId(id).filter(account -> account.status() == IdentityAccountStatus.ACTIVE
                && account.roles().contains("PLATFORM_SUPPORT") && !account.roles().contains("PROVIDER_PILOT")).isPresent();
    }

    void lockDispatch() {
        reception.lockDispatch();
    }

    /** Caller acquired dispatch lock before locking the conversation, in the customer-message transaction. */
    void customerArrived(ConversationRow before) {
        if (reception.enqueue(before.id()) > 0) {
            reception.audit(before.id(), "ENQUEUE", null, before.receptionOwner(), null);
        } else {
            reception.startWaiting(before.id());
        }
        dispatch();
    }

    @Transactional
    public void transfer(UUID conversationId, UUID actorId, boolean supervisor, UUID targetAgentId, int version) {
        lockDispatch();
        ConversationRow current = lockOwned(conversationId, actorId, supervisor);
        requireActive(current, version);
        if (targetAgentId == null || targetAgentId.equals(current.receptionOwner())) {
            throw new IllegalArgumentException("a different target agent is required");
        }
        if (!reception.online(targetAgentId) || !eligible(targetAgentId)) {
            throw new SupportException(Error.COUNTERPART_UNAVAILABLE);
        }
        reception.assign(conversationId, targetAgentId);
        reception.rotate(targetAgentId);
        reception.audit(conversationId, "TRANSFER", actorId, current.receptionOwner(), targetAgentId);
    }

    @Transactional
    public void end(UUID conversationId, UUID actorId, int version) {
        lockDispatch();
        ConversationRow current = lockOwned(conversationId, actorId, false);
        if ("ENDED".equals(current.receptionState()) && version == current.receptionVersion() - 1
                && "RECEPTION_ENDED".equals(current.lastSystemEvent())) {
            return; // The first request committed but its response may not have reached the operator.
        }
        requireActive(current, version);
        int seq = current.messageCount() + 1;
        OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC);
        UUID message = reception.insertEndMessage(conversationId, seq, actorId, END_MESSAGE, at);
        if (conversations.recordDeskMessage(conversationId, seq, at) != 1 || reception.finish(conversationId) != 1) {
            throw new SupportException(Error.VERSION_CONFLICT);
        }
        reception.audit(conversationId, "END", actorId, current.receptionOwner(), null);
        notifier.receptionEnded(current.customerId(), conversationId, message, at.toInstant());
    }

    private ConversationRow lockOwned(UUID conversationId, UUID actorId, boolean supervisor) {
        ConversationRow row = conversations.lockDeskConversation(true, null, conversationId);
        if (row == null) throw new SupportException(Error.NOT_FOUND);
        if (!supervisor && !actorId.equals(row.receptionOwner())) throw new SupportException(Error.FORBIDDEN);
        return row;
    }

    private static void requireActive(ConversationRow row, int version) {
        if (!"ACTIVE".equals(row.receptionState()) || row.receptionVersion() != version) {
            throw new SupportException(Error.VERSION_CONFLICT);
        }
    }

    @Scheduled(fixedDelayString = "${support.reception.sweep-ms:5000}")
    @Transactional
    public void sweep() {
        lockDispatch();
        dispatch();
    }

    private void dispatch() {
        reception.requeueUnavailable();
        var waiting = reception.waiting();
        for (UUID id : waiting) {
            UUID next = reception.leastBusy();
            // Recheck roles at assignment time, including when the last heartbeat pre-dates revocation.
            while (next != null && !eligible(next)) {
                reception.stop(next);
                next = reception.leastBusy();
            }
            if (next == null) break;
            reception.assign(id, next);
            reception.rotate(next);
            reception.audit(id, "ASSIGN", null, null, next);
        }
    }
}
