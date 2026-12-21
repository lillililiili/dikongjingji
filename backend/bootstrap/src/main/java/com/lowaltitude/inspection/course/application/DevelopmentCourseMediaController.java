package com.lowaltitude.inspection.course.application;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.ops.media.OpsMediaService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** 仅在学习资格校验成功后为本地视频发放临时地址，支持播放器分段读取。 */
@RestController
@Profile("dev")
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public final class DevelopmentCourseMediaController {
    static final String PATH = "/api/v1/dev-media/course/lessons/";
    private static final String LOCAL = "https://media.dev.localhost/ops-media/";
    private static final int MAX_TICKETS = 2048;
    private final Map<UUID, Ticket> tickets = new LinkedHashMap<>();
    private final OpsMediaService media;
    private final Clock clock;

    public DevelopmentCourseMediaController(OpsMediaService media, Clock clock) {
        this.media = media;
        this.clock = clock;
    }

    CoursePlaybackView forLearner(CoursePlaybackView playback) {
        String url = playback.playUrl();
        if (url == null || !url.startsWith(LOCAL) || !media.isUploadedUrl(url, true)) {
            return playback;
        }
        UUID token = UUID.randomUUID();
        Instant now = clock.instant();
        long validSeconds = Math.min(14400L, playback.durationSeconds() + 900L);
        synchronized (tickets) {
            tickets.values().removeIf(ticket -> !ticket.expiresAt().isAfter(now));
            if (tickets.size() >= MAX_TICKETS) {
                tickets.remove(tickets.keySet().iterator().next());
            }
            tickets.put(token, new Ticket(url.substring(LOCAL.length()), now.plusSeconds(validSeconds)));
        }
        return new CoursePlaybackView(playback.enrollmentId(), playback.lessonId(), PATH + token,
                playback.durationSeconds(), playback.refundability());
    }

    @GetMapping(PATH + "{token}")
    public ResponseEntity<Resource> video(@PathVariable UUID token) {
        Ticket ticket;
        synchronized (tickets) {
            ticket = tickets.get(token);
            if (ticket == null || !ticket.expiresAt().isAfter(clock.instant())) {
                tickets.remove(token);
                return ResponseEntity.status(404).cacheControl(CacheControl.noStore()).build();
            }
        }
        var content = media.open(ticket.fileName());
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(content.contentType()))
                .cacheControl(CacheControl.noStore()).header("X-Content-Type-Options", "nosniff")
                .body(content.content());
    }

    private record Ticket(String fileName, Instant expiresAt) { }
}
