package com.lowaltitude.inspection.support.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.domain.AccountStatePort;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.identity.domain.IdentityAccount;
import com.lowaltitude.inspection.identity.domain.IdentityAccountPort;
import com.lowaltitude.inspection.identity.domain.IdentityAccountStatus;
import jakarta.websocket.CloseReason;
import jakarta.websocket.MessageHandler;
import jakarta.websocket.RemoteEndpoint;
import jakarta.websocket.SendHandler;
import jakarta.websocket.SendResult;
import jakarta.websocket.Session;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;

class SupportRealtimeTest {
    private final UUID buyer = UUID.randomUUID(), org = UUID.randomUUID(), conversation = UUID.randomUUID();
    private final IdentityAccountPort identities = mock();
    private final AccountStatePort accounts = mock();
    private final JdbcTemplate jdbc = mock();
    private final SupportSocketTickets tickets = new SupportSocketTickets(jdbc, identities, accounts);
    private final SupportService service = mock();
    private final ObjectMapper json = Jackson2ObjectMapperBuilder.json().build();
    private final SupportSocketHub hub = new SupportSocketHub(service, tickets, json);

    @Test
    void signalsContainOnlyTheConversationIdAndGoOnlyToTheMatchingParties() throws Exception {
        Peer customer = connect(grant(SupportSocketTickets.Scope.CUSTOMER, buyer, null));
        Peer otherCustomer = connect(grant(SupportSocketTickets.Scope.CUSTOMER, UUID.randomUUID(), null));
        UUID agent = UUID.randomUUID();
        Peer platform = connect(grant(SupportSocketTickets.Scope.PLATFORM, agent, null));
        Peer operator = connect(grant(SupportSocketTickets.Scope.PROVIDER, UUID.randomUUID(), org));
        Peer otherOperator = connect(grant(SupportSocketTickets.Scope.PROVIDER, UUID.randomUUID(), UUID.randomUUID()));
        hub.changed(new SupportSocketHub.Change(conversation, buyer, org, "message", null, null, false, false));
        assertThat(customer.frames).hasSize(2);
        assertThat(operator.frames).isEqualTo(customer.frames);
        assertThat(otherCustomer.frames).hasSize(1);
        assertThat(otherOperator.frames).hasSize(1);
        assertThat(platform.frames).hasSize(1);
        JsonNode frame = customer.frames.getLast();
        assertThat(frame.size()).isEqualTo(3);
        assertThat(frame.path("conversationId").asText()).isEqualTo(conversation.toString());
        hub.changed(new SupportSocketHub.Change(conversation, buyer, null, "read", agent, agent, false, false));
        assertThat(platform.frames.getLast().path("reason").asText()).isEqualTo("read");
        assertThat(operator.frames).hasSize(2);
    }

    @Test
    void agentsReceivePrivateEventsOnlyWhileTheyOwnTheConversation() throws Exception {
        var a = grant(SupportSocketTickets.Scope.PLATFORM, UUID.randomUUID(), null);
        var b = grant(SupportSocketTickets.Scope.PLATFORM, UUID.randomUUID(), null);
        Peer first = connect(a), second = connect(b);
        Peer third = connect(grant(SupportSocketTickets.Scope.PLATFORM, UUID.randomUUID(), null));
        Peer customer = connect(grant(SupportSocketTickets.Scope.CUSTOMER, buyer, null));
        hub.changed(new SupportSocketHub.Change(conversation, buyer, null, "assignment", a.subject(), null, false, true));
        assertThat(first.frames.getLast().path("conversationId").asText()).isEqualTo(conversation.toString());
        assertThat(second.frames.getLast()).isEqualTo(json.readTree("{\"type\":\"queueChanged\"}"));
        hub.changed(new SupportSocketHub.Change(conversation, buyer, null, "assignment", b.subject(), a.subject(), false, false));
        assertThat(first.frames.getLast().path("reason").asText()).isEqualTo("assignment");
        assertThat(second.frames.getLast().path("reason").asText()).isEqualTo("assignment");
        int formerCount = first.frames.size(), unrelatedCount = third.frames.size();
        hub.changed(new SupportSocketHub.Change(conversation, buyer, null, "message", b.subject(), b.subject(), false, false));
        assertThat(first.frames).hasSize(formerCount);
        assertThat(third.frames).hasSize(unrelatedCount);
        assertThat(second.frames.getLast().path("reason").asText()).isEqualTo("message");
        assertThat(customer.frames.getLast().path("reason").asText()).isEqualTo("message");

        var key = UUID.randomUUID();
        var draft = new SupportMessageDraft("继续回复", null);
        when(service.deskSend(SupportDesk.platformSupport(a.subject(), false), a.subject(), conversation, key, draft))
                .thenThrow(new SupportException(SupportException.Error.FORBIDDEN));
        first.receive.accept(json.writeValueAsString(new SupportSocketHub.Command("send", conversation, key, "继续回复", null)));
        assertThat(first.frames.getLast().path("status").asInt()).isEqualTo(403);
    }

    @Test
    void sendsUseTheSameServiceAndIdempotencyKeyAndOnlyAckCommittedMessages() throws Exception {
        Peer client = connect(grant(SupportSocketTickets.Scope.CUSTOMER, buyer, null));
        UUID key = UUID.randomUUID();
        var body = new SupportMessageDraft("你好", null);
        var message = new SupportMessageView(UUID.randomUUID(), 3, SupportSenderSide.CUSTOMER, true,
                SupportMessageKind.TEXT, "你好", null, OffsetDateTime.now(), null);
        when(service.send(buyer, conversation, key, body)).thenReturn(new SupportMessageSent(message, true))
                .thenThrow(new SupportException(SupportException.Error.IDEMPOTENCY_CONFLICT));
        String command = json.writeValueAsString(new SupportSocketHub.Command("send", conversation, key, "你好", null));
        client.receive.accept(command);
        assertThat(client.frames.getLast().at("/message/messageId").asText()).isEqualTo(message.messageId().toString());
        assertThat(client.frames.getLast().path("requestId").asText()).isEqualTo(key.toString());
        client.receive.accept(command);
        assertThat(client.frames.getLast().path("status").asInt()).isEqualTo(409);
        client.receive.accept("{\"type\":\"ping\"}");
        assertThat(client.frames.getLast().path("type").asText()).isEqualTo("pong");
    }

    @Test
    void revokedAndExpiredSessionsCannotSendOrReceiveAdditionalEvents() throws Exception {
        var grant = grant(SupportSocketTickets.Scope.CUSTOMER, buyer, null);
        Peer client = connect(grant);
        when(accounts.isSessionActive(grant.sessionId(), buyer)).thenReturn(false);
        hub.changed(new SupportSocketHub.Change(conversation, buyer, null, "message", null, null, true, true));
        verify(client.session).close(any(CloseReason.class));
        assertThat(client.frames).hasSize(1);
        client.receive.accept("{\"type\":\"ping\"}");
        assertThat(client.frames).hasSize(1);
        var expired = new SupportSocketTickets.Grant(grant.scope(), buyer, null, 1, null, Instant.EPOCH);
        assertThat(tickets.active(expired)).isFalse();
        verifyNoInteractions(service);
    }

    @Test
    void removingTheDeskRoleRevokesAnAlreadyOpenSocketEvenWithTheSameTokenVersion() throws Exception {
        var grant = grant(SupportSocketTickets.Scope.PLATFORM, UUID.randomUUID(), null);
        Peer client = connect(grant);
        when(identities.findBySubjectId(grant.subject())).thenReturn(Optional.of(new IdentityAccount(
                grant.subject(), "operator", null, IdentityAccountStatus.ACTIVE, Set.of("CUSTOMER"),
                grant.organization(), Set.of(), grant.version())));
        hub.changed(new SupportSocketHub.Change(conversation, buyer, null, "message", null, null, true, true));
        verify(client.session).close(any(CloseReason.class));
        assertThat(client.frames).hasSize(1);
    }

    @Test
    void unauthorizedTicketScopesAndMalformedTicketsCannotReachTheDatabase() {
        var buyerAuth = new TestingAuthenticationToken(new CurrentSubject(buyer, Set.of("CUSTOMER"), org, Set.of(), 1), null);
        for (var scope : List.of(SupportSocketTickets.Scope.PROVIDER, SupportSocketTickets.Scope.PLATFORM))
            assertThatThrownBy(() -> tickets.issue(buyerAuth, scope)).isInstanceOf(SupportException.class);
        assertThat(tickets.take("invalid-ticket")).isNull();
        verifyNoInteractions(jdbc);
    }

    private SupportSocketTickets.Grant grant(SupportSocketTickets.Scope scope, UUID user, UUID organization) {
        return new SupportSocketTickets.Grant(scope, user, organization, 1, UUID.randomUUID(), Instant.now().plusSeconds(60));
    }

    private static final class Peer {
        Session session = mock();
        List<JsonNode> frames = new ArrayList<>();
        Consumer<String> receive;
    }

    private Peer connect(SupportSocketTickets.Grant grant) throws Exception {
        Peer peer = new Peer();
        String role = switch (grant.scope()) {
            case CUSTOMER -> "CUSTOMER";
            case PLATFORM -> "PLATFORM_SUPPORT";
            case PROVIDER -> "PROVIDER_OPERATOR";
        };
        when(identities.findBySubjectId(grant.subject())).thenReturn(Optional.of(new IdentityAccount(
                grant.subject(), "user", null, IdentityAccountStatus.ACTIVE, Set.of(role),
                grant.organization(), Set.of(), grant.version())));
        when(accounts.isSessionActive(grant.sessionId(), grant.subject())).thenReturn(true);
        RemoteEndpoint.Async transport = mock();
        when(peer.session.getAsyncRemote()).thenReturn(transport);
        doAnswer(i -> {
            peer.frames.add(json.readTree((String) i.getArgument(0)));
            ((SendHandler) i.getArgument(1)).onResult(new SendResult());
            return null;
        }).when(transport).sendText(anyString(), any(SendHandler.class));
        doAnswer(i -> {
            MessageHandler.Whole<String> handler = i.getArgument(1);
            peer.receive = handler::onMessage;
            return null;
        }).when(peer.session).addMessageHandler(eq(String.class), ArgumentMatchers.<MessageHandler.Whole<String>>any());
        hub.listening(true);
        hub.endpoint(grant).onOpen(peer.session, null);
        return peer;
    }
}
