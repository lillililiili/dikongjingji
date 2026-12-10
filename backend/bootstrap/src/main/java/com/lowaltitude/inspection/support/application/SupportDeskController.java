package com.lowaltitude.inspection.support.application;

import java.util.List;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 回复方的客服会话（G1 受权接口；页面在运营端：机构工作台“客服会话”、平台“客服会话”）。
 * /api/v1/provider/conversations…：服务商操作员（令牌里要有机构），看对方是本机构的商家、服务商会话。
 * /api/v1/platform/support/conversations…：平台客服或平台运营（契约 1.1.0），看对方是平台客服的会话；
 * 列表可按 sort=UNREAD_FIRST 把有未读的排前面。
 * 两边都只看到客户的显示名，看不到手机号和地址。
 */
@RestController
public final class SupportDeskController {

    private static final String PROVIDER = "/api/v1/provider/conversations";
    private static final String PLATFORM = "/api/v1/platform/support/conversations";
    private static final String RECEPTION = "/api/v1/platform/support/reception";

    private final SupportService service;
    private final PlatformReceptionService reception;

    public SupportDeskController(SupportService service, PlatformReceptionService reception) {
        this.service = service;
        this.reception = reception;
    }

    // ---- 商家、服务商 ----

    @GetMapping(PROVIDER)
    public SupportDeskConversationPageView providerConversations(
            Authentication authentication,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.deskConversations(organization(authentication).desk(), page, size);
    }

    @GetMapping(PROVIDER + "/{conversationId}/messages")
    public SupportDeskMessagePageView providerMessages(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @RequestParam(required = false) Integer before,
            @RequestParam(required = false) Integer size
    ) {
        return service.deskMessages(organization(authentication).desk(), conversationId, before, size);
    }

    @PostMapping(PROVIDER + "/{conversationId}/messages")
    public ResponseEntity<SupportMessageView> providerReply(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestBody SupportController.MessageRequest request
    ) {
        Desk desk = organization(authentication);
        return sent(service.deskSend(desk.desk(), desk.operatorId(), conversationId, idempotencyKey,
                request.draft()));
    }

    @PostMapping(PROVIDER + "/{conversationId}/read")
    public SupportDeskConversationView providerRead(Authentication authentication, @PathVariable UUID conversationId) {
        return service.deskRead(organization(authentication).desk(), conversationId);
    }

    // ---- 平台客服 ----

    /** sort（契约 1.1.0）：LATEST（默认）或 UNREAD_FIRST，只认大写；别的值 400。 */
    @GetMapping(PLATFORM)
    public SupportDeskConversationPageView platformConversations(
            Authentication authentication,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "LATEST") String sort,
            @RequestParam(defaultValue = "ALL") String queue,
            @RequestParam(defaultValue = "MINE") SupportDeskScope scope,
            @RequestParam(required = false) String keyword
    ) {
        SupportDesk desk = platform(authentication).desk();
        return service.deskConversations(desk, page, size, sort(sort), SupportDeskQueue.valueOf(queue), keyword, scope);
    }

    private static SupportDeskSort sort(String value) {
        for (SupportDeskSort sort : SupportDeskSort.values()) {
            if (sort.name().equals(value)) {
                return sort;
            }
        }
        throw new IllegalArgumentException("sort is invalid");
    }

    @GetMapping(PLATFORM + "/{conversationId}/messages")
    public SupportDeskMessagePageView platformMessages(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @RequestParam(required = false) Integer before,
            @RequestParam(required = false) Integer size
    ) {
        return service.deskMessages(platform(authentication).desk(), conversationId, before, size);
    }

    @PostMapping(PLATFORM + "/{conversationId}/messages")
    public ResponseEntity<SupportMessageView> platformReply(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @RequestHeader("Idempotency-Key") UUID idempotencyKey,
            @RequestBody SupportController.MessageRequest request
    ) {
        Desk desk = platform(authentication);
        return sent(service.deskSend(desk.desk(), desk.operatorId(), conversationId, idempotencyKey,
                request.draft()));
    }

    @PostMapping(PLATFORM + "/{conversationId}/read")
    public SupportDeskConversationView platformRead(Authentication authentication, @PathVariable UUID conversationId) {
        return service.deskRead(platform(authentication).desk(), conversationId);
    }

    @GetMapping(RECEPTION)
    public PlatformReceptionService.Presence presence(Authentication authentication) {
        return reception.presence(SupportSubjects.platformSupport(authentication).subjectId());
    }

    public record AvailabilityRequest(Boolean accepting) {}

    @PutMapping(RECEPTION)
    public PlatformReceptionService.Presence availability(Authentication authentication, @RequestBody AvailabilityRequest body) {
        UUID agent = receivingAgent(authentication);
        if (body.accepting() == null) throw new IllegalArgumentException("accepting is required");
        return reception.setAccepting(agent, body.accepting());
    }

    @PostMapping(RECEPTION + "/heartbeat")
    public PlatformReceptionService.Presence heartbeat(Authentication authentication) {
        return reception.heartbeat(receivingAgent(authentication));
    }

    public record AgentList(List<PlatformReceptionService.Agent> items) {}

    @GetMapping(RECEPTION + "/agents")
    public AgentList agents(Authentication authentication) {
        return new AgentList(reception.targets(SupportSubjects.platformSupport(authentication).subjectId()));
    }

    public record TransferRequest(UUID operatorId, Integer version) {}
    public record EndRequest(Integer version) {}

    @PostMapping(PLATFORM + "/{conversationId}/transfer")
    public ResponseEntity<Void> transfer(Authentication authentication, @PathVariable UUID conversationId,
                                          @RequestBody TransferRequest body) {
        var actor = SupportSubjects.platformSupport(authentication);
        if (body.operatorId() == null) throw new IllegalArgumentException("operatorId is required");
        reception.transfer(conversationId, actor.subjectId(), actor.roles().contains(SupportSubjects.PLATFORM_OPERATOR),
                body.operatorId(), version(body.version()));
        return ResponseEntity.noContent().build();
    }

    @PostMapping(PLATFORM + "/{conversationId}/end")
    public ResponseEntity<Void> end(Authentication authentication, @PathVariable UUID conversationId, @RequestBody EndRequest body) {
        reception.end(conversationId, receivingAgent(authentication), version(body.version()));
        return ResponseEntity.noContent().build();
    }

    private static int version(Integer version) {
        if (version == null || version < 0) throw new IllegalArgumentException("version is required");
        return version;
    }

    private static UUID receivingAgent(Authentication authentication) {
        var actor = SupportSubjects.platformSupport(authentication);
        if (!actor.roles().contains(SupportSubjects.PLATFORM_SUPPORT)) throw new SupportException(SupportException.Error.FORBIDDEN);
        return actor.subjectId();
    }

    private static Desk organization(Authentication authentication) {
        SupportSubjects.Subject subject = SupportSubjects.providerOperator(authentication);
        return new Desk(SupportDesk.organization(subject.organizationId()), subject.subjectId());
    }

    private static Desk platform(Authentication authentication) {
        var actor = SupportSubjects.platformSupport(authentication);
        return new Desk(SupportDesk.platformSupport(actor.subjectId(), actor.roles().contains(SupportSubjects.PLATFORM_OPERATOR)), actor.subjectId());
    }

    private static ResponseEntity<SupportMessageView> sent(SupportMessageSent sent) {
        return ResponseEntity.status(sent.created() ? 201 : 200).body(sent.message());
    }

    private record Desk(SupportDesk desk, UUID operatorId) {
    }
}
