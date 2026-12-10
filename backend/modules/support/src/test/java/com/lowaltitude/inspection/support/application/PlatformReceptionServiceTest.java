package com.lowaltitude.inspection.support.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.IdentityAccount;
import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.identity.domain.IdentityAccountStatus;
import com.lowaltitude.inspection.support.infrastructure.persistence.PlatformReceptionMapper;
import com.lowaltitude.inspection.support.infrastructure.persistence.SupportMapper;
import com.lowaltitude.inspection.support.infrastructure.persistence.SupportMapper.ConversationRow;
import org.junit.jupiter.api.Test;

class PlatformReceptionServiceTest {
    private final UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID();
    private final PlatformReceptionMapper routing = mock(PlatformReceptionMapper.class);
    private final SupportMapper conversations = mock(SupportMapper.class);
    private final IdentityAccountPort users = mock(IdentityAccountPort.class);
    private final SupportPorts.Profiles profiles = mock(SupportPorts.Profiles.class);
    private final PlatformReceptionService desk = new PlatformReceptionService(routing, conversations, users, profiles, 15, 90);

    private void eligible(UUID id) {
        when(users.findBySubjectId(id)).thenReturn(Optional.of(new IdentityAccount(id, "support", "unused",
                IdentityAccountStatus.ACTIVE, Set.of("PLATFORM_SUPPORT"), null, Set.of(), 0)));
    }

    private void active(UUID id, UUID owner) {
        var row = mock(ConversationRow.class);
        when(row.receptionState()).thenReturn("ACTIVE");
        when(row.receptionVersion()).thenReturn(2);
        when(row.receptionOwner()).thenReturn(owner);
        when(conversations.lockDeskConversation(true, null, id)).thenReturn(row);
    }

    @Test
    void inactiveAccountAndNonStaffCannotBeSelectedEvenWithAnUnexpiredLease() {
        UUID first = UUID.randomUUID(), second = UUID.randomUUID();
        when(routing.waiting()).thenReturn(List.of(first, second));
        when(routing.leastBusy()).thenReturn(a, b, (UUID) null);
        eligible(b);
        desk.sweep();
        var ordered = inOrder(routing);
        ordered.verify(routing).lockDispatch();
        ordered.verify(routing).requeueUnavailable();
        ordered.verify(routing).waiting();
        ordered.verify(routing).stop(a);
        ordered.verify(routing).assign(first, b);
        ordered.verify(routing).rotate(b);
        ordered.verify(routing).audit(first, "ASSIGN", null, null, b);
        verify(routing, never()).assign(eq(second), any());
    }

    @Test
    void aHeartbeatCannotOpenAClosedOrExpiredShift() {
        assertThat(desk.heartbeat(a)).isEqualTo(new PlatformReceptionService.Presence(a, false, 15));
        verify(routing).renew(a, 90);
        verify(routing, never()).setPresence(any(), any(), anyBoolean(), anyInt());
        assertThatThrownBy(() -> desk.setAccepting(a, true)).hasMessage("FORBIDDEN");
    }

    @Test
    void transferRequiresTheOwnerOrSupervisorTheCurrentVersionAndAnAvailableDifferentTarget() {
        active(c, a);
        assertThatThrownBy(() -> desk.transfer(c, b, false, a, 2)).hasMessage("FORBIDDEN");
        assertThatThrownBy(() -> desk.transfer(c, a, false, b, 1)).hasMessage("VERSION_CONFLICT");
        assertThatThrownBy(() -> desk.transfer(c, a, false, a, 2)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> desk.transfer(c, a, false, b, 2)).hasMessage("COUNTERPART_UNAVAILABLE");
        when(routing.online(b)).thenReturn(true);
        assertThatThrownBy(() -> desk.transfer(c, a, false, b, 2)).hasMessage("COUNTERPART_UNAVAILABLE");
        verify(routing, never()).assign(any(), any());
        eligible(b);
        UUID supervisor = UUID.randomUUID();
        desk.transfer(c, supervisor, true, b, 2);
        verify(routing).assign(c, b);
        verify(routing).audit(c, "TRANSFER", supervisor, a, b);
    }

    @Test
    void endRequiresTheCurrentOwnerAndRejectsStaleActions() {
        active(c, b);
        assertThatThrownBy(() -> desk.end(c, a, 2)).hasMessage("FORBIDDEN");
        assertThatThrownBy(() -> desk.end(c, b, 1)).hasMessage("VERSION_CONFLICT");
        verify(routing, never()).finish(any());
        desk.end(c, b, 2);
        verify(routing).finish(c);
        verify(routing).audit(c, "END", b, b, null);
    }
}
