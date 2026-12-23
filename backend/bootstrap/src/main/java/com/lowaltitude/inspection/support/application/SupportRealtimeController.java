package com.lowaltitude.inspection.support.application;

import java.io.IOException;
import java.util.Map;

import com.lowaltitude.inspection.bootstrap.security.WorkbenchAccess;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.websocket.DeploymentException;
import jakarta.websocket.Endpoint;
import jakarta.websocket.server.ServerContainer;
import jakarta.websocket.server.ServerEndpointConfig;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public final class SupportRealtimeController {
    static final String PATH = "/api/v1/support/realtime/ws";
    private final SupportSocketTickets tickets;
    private final SupportSocketHub hub;

    private final WorkbenchAccess access;

    SupportRealtimeController(SupportSocketTickets tickets, SupportSocketHub hub, WorkbenchAccess access) {
        this.access = access;
        this.tickets = tickets;
        this.hub = hub;
    }

    record TicketRequest(SupportSocketTickets.Scope scope) {}
    record Ticket(String ticket, int expiresInSeconds) {}

    @PostMapping("/api/v1/support/realtime/ticket")
    public ResponseEntity<Ticket> ticket(Authentication auth, @RequestBody TicketRequest request) {
        if (request.scope() == SupportSocketTickets.Scope.PROVIDER) access.require(!access.enabled().isEmpty());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new Ticket(tickets.issue(auth, request.scope()), SupportSocketTickets.TTL_SECONDS));
    }

    @GetMapping(PATH)
    public void upgrade(@RequestParam String ticket, HttpServletRequest request, HttpServletResponse response)
            throws IOException, DeploymentException {
        response.setHeader("Cache-Control", "no-store");
        if (!"websocket".equalsIgnoreCase(request.getHeader("Upgrade"))) {
            response.setStatus(426);
            return;
        }
        var container = (ServerContainer) request.getServletContext().getAttribute(ServerContainer.class.getName());
        if (container == null || !hub.listening()) {
            response.setStatus(503);
            return;
        }
        var grant = tickets.take(ticket);
        if (grant == null || !tickets.active(grant)) {
            response.setStatus(401);
            return;
        }
        var config = ServerEndpointConfig.Builder.create(Endpoint.class, PATH)
                .configurator(new ServerEndpointConfig.Configurator() {
                    @Override
                    public <T> T getEndpointInstance(Class<T> type) {
                        return type.cast(hub.endpoint(grant));
                    }
                }).build();
        container.upgradeHttpToWebSocket(request, response, config, Map.of());
    }
}
