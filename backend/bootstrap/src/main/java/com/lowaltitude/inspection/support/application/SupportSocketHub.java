package com.lowaltitude.inspection.support.application;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.domain.IdentityAccount;
import jakarta.websocket.CloseReason;
import jakarta.websocket.Endpoint;
import jakarta.websocket.EndpointConfig;
import jakarta.websocket.Session;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
final class SupportSocketHub {
    private static final Logger LOG = LoggerFactory.getLogger(SupportSocketHub.class);
    record Change(UUID conversationId, UUID customerId, UUID organizationId, String reason,
                  UUID ownerId, UUID previousOwnerId, boolean waiting, boolean previousWaiting) {}
    record Command(String type, UUID conversationId, UUID requestId, String text, SupportController.CardRequest card) {}
    record Failure(String type, UUID requestId, String code, String message, int status) {}
    private final Set<Client> clients = ConcurrentHashMap.newKeySet();
    private final SupportService service;
    private final SupportSocketTickets tickets;
    private final ObjectMapper json;
    private volatile boolean listening;

    SupportSocketHub(SupportService service, SupportSocketTickets tickets, ObjectMapper json) {
        this.service = service;
        this.tickets = tickets;
        this.json = json;
    }

    boolean listening() { return listening; }

    void listening(boolean available) {
        listening = available;
        if (!available) clients.forEach(client -> client.close(1012, "Reconnect to sync"));
    }

    void changed(Change change) {
        for (Client client : clients) {
            if (!client.grant.allows(change)) continue;
            IdentityAccount account = client.authorizedAccount();
            if (account == null) continue;
            if (client.grant.scope() == SupportSocketTickets.Scope.PLATFORM
                    && !account.roles().contains(SupportSubjects.PLATFORM_OPERATOR) && !change.waiting()
                    && !client.grant.subject().equals(change.ownerId()) && !client.grant.subject().equals(change.previousOwnerId())) {
                // Re-fetch the waiting queue without disclosing another agent's private conversation ID.
                if (change.previousWaiting()) client.write(Map.of("type", "queueChanged"));
                continue;
            }
            client.write(Map.of("type", "changed", "reason", change.reason(), "conversationId", change.conversationId()));
        }
    }

    Endpoint endpoint(SupportSocketTickets.Grant grant) {
        return new Endpoint() {
            private Client client;

            @Override
            public void onOpen(Session session, EndpointConfig config) {
                session.setMaxIdleTimeout(90_000);
                session.setMaxTextMessageBufferSize(16_384);
                session.getAsyncRemote().setSendTimeout(5_000);
                client = new Client(session, grant);
                clients.add(client);
                if (!listening) {
                    client.close(1012, "Reconnect to sync");
                    return;
                }
                if (client.authorizedAccount() == null) return;
                session.addMessageHandler(String.class, client::receive);
                client.write(Map.of("type", "ready"));
            }

            @Override
            public void onClose(Session session, CloseReason reason) {
                if (client != null) clients.remove(client);
            }

            @Override
            public void onError(Session session, Throwable error) {
                if (client != null) client.close(1011, "Connection interrupted");
            }
        };
    }

    private final class Client {
        private final Session session;
        private final SupportSocketTickets.Grant grant;
        private final ArrayDeque<String> outgoing = new ArrayDeque<>();
        private boolean writing;
        private boolean closed;

        Client(Session session, SupportSocketTickets.Grant grant) {
            this.session = session;
            this.grant = grant;
        }

        IdentityAccount authorizedAccount() {
            try {
                var account = tickets.activeAccount(grant);
                if (account.isPresent()) return account.get();
                close(1008, "Session expired");
            } catch (RuntimeException unavailable) {
                close(1011, "Authorization unavailable");
            }
            return null;
        }

        void receive(String raw) {
            IdentityAccount actor = authorizedAccount();
            if (actor == null) return;
            Command c = null;
            try {
                c = json.readValue(raw, Command.class);
                if (c == null || c.type() == null) throw new IllegalArgumentException();
                if ("ping".equals(c.type())) {
                    write(Map.of("type", "pong"));
                    return;
                }
                if (!"send".equals(c.type()) || c.conversationId() == null || c.requestId() == null)
                    throw new IllegalArgumentException();
                var body = new SupportController.MessageRequest(c.text(), c.card()).draft();
                var sent = switch (grant.scope()) {
                    case CUSTOMER -> service.send(grant.subject(), c.conversationId(), c.requestId(), body);
                    case PLATFORM -> service.deskSend(SupportDesk.platformSupport(grant.subject(),
                            actor.roles().contains(SupportSubjects.PLATFORM_OPERATOR)), grant.subject(), c.conversationId(), c.requestId(), body);
                    case PROVIDER -> service.deskSend(SupportDesk.organization(grant.organization()), grant.subject(),
                            c.conversationId(), c.requestId(), body);
                };
                write(Map.of("type", "ack", "requestId", c.requestId(), "conversationId", c.conversationId(),
                        "message", sent.message()));
            } catch (SupportException e) {
                UUID requestId = c == null ? null : c.requestId();
                Failure failure = switch (e.error()) {
                    case NOT_FOUND -> new Failure("error", requestId, "COMMON_NOT_FOUND", "会话不存在", 404);
                    case FORBIDDEN -> new Failure("error", requestId, "COMMON_FORBIDDEN", "无权限访问", 403);
                    case IDEMPOTENCY_CONFLICT -> new Failure("error", requestId, "SUPPORT_IDEMPOTENCY_KEY_REUSED", "幂等键已用于不同请求", 409);
                    default -> new Failure("error", requestId, "SUPPORT_CONFLICT", "当前会话无法发送消息", 409);
                };
                write(failure);
            } catch (JsonProcessingException | IllegalArgumentException invalid) {
                write(new Failure("error", c == null ? null : c.requestId(), "COMMON_INVALID_ARGUMENT", "请求参数无效", 400));
            } catch (RuntimeException unavailable) {
                LOG.warn("Support message processing failed ({})", unavailable.getClass().getSimpleName());
                write(new Failure("error", c == null ? null : c.requestId(), "COMMON_SERVER_ERROR", "发送失败，请重试", 503));
            }
        }

        // Serialize asynchronous writes: commit notifications and the sender's ack can arrive concurrently.
        synchronized void write(Object frame) {
            if (closed) return;
            if (outgoing.size() >= 64) {
                close(1013, "Reconnect to sync");
                return;
            }
            try {
                outgoing.addLast(json.writeValueAsString(frame));
                if (!writing) writeNext();
            } catch (JsonProcessingException failed) {
                close(1011, "Frame unavailable");
            }
        }

        private synchronized void writeNext() {
            String next = outgoing.pollFirst();
            writing = next != null && !closed;
            if (!writing) return;
            try {
                session.getAsyncRemote().sendText(next, result -> {
                    if (result.isOK()) writeNext();
                    else close(1011, "Connection interrupted");
                });
            } catch (RuntimeException closedSession) {
                close(1011, "Connection interrupted");
            }
        }

        synchronized void close(int code, String reason) {
            if (closed) return;
            closed = true;
            clients.remove(this);
            outgoing.clear();
            try {
                session.close(new CloseReason(CloseReason.CloseCodes.getCloseCode(code), reason));
            } catch (IOException | IllegalStateException alreadyClosed) {
                // No further writes or subscriptions survive the transport.
            }
        }
    }
}
