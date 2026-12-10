package com.lowaltitude.inspection.support.application;

import java.sql.Connection;
import java.sql.Statement;
import javax.sql.DataSource;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.postgresql.PGConnection;
import org.postgresql.PGNotification;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/** Each API instance listens to its own business database. A lost LISTEN forces clients to reconnect and catch up. */
@Component
final class SupportConversationListener implements SmartLifecycle {
    private static final Logger LOG = LoggerFactory.getLogger(SupportConversationListener.class);
    private final DataSource source;
    private final ObjectMapper json;
    private final SupportSocketHub hub;
    private volatile boolean running;
    private Thread thread;

    SupportConversationListener(DataSource source, ObjectMapper json, SupportSocketHub hub) {
        this.source = source;
        this.json = json;
        this.hub = hub;
    }

    @Override
    public synchronized void start() {
        if (running) return;
        running = true;
        thread = Thread.ofPlatform().daemon().name("support-conversation-listener").start(this::listen);
    }

    private void listen() {
        while (running) {
            try (Connection connection = source.getConnection(); Statement sql = connection.createStatement()) {
                connection.setAutoCommit(true);
                sql.execute("LISTEN support_conversation_changed");
                PGConnection pg = connection.unwrap(PGConnection.class);
                hub.listening(true);
                while (running) {
                    PGNotification[] notifications = pg.getNotifications(1000);
                    if (notifications != null) {
                        for (PGNotification n : notifications) {
                            hub.changed(json.readValue(n.getParameter(), SupportSocketHub.Change.class));
                        }
                    }
                }
                sql.execute("UNLISTEN support_conversation_changed");
            } catch (Exception disconnected) {
                if (running) LOG.warn("Support chat listener reconnecting ({})", disconnected.getClass().getSimpleName());
            } finally {
                hub.listening(false);
            }
            if (running) {
                try {
                    Thread.sleep(2_000);
                } catch (InterruptedException stopping) {
                    Thread.currentThread().interrupt();
                    return;
                }
            }
        }
    }

    @Override
    public synchronized void stop() {
        running = false;
        if (thread != null) thread.interrupt();
    }

    @Override
    public boolean isRunning() { return running; }
}
