package com.lowaltitude.inspection.course.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

import com.lowaltitude.inspection.ops.media.OpsMediaService;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class DevelopmentCourseMediaControllerTest {
    @Test
    void onlyIssuedUnexpiredLinksCanReadTheVideoIncludingRangeRequests() throws Exception {
        var media = mock(OpsMediaService.class);
        var clock = mock(Clock.class);
        Instant start = Instant.parse("2026-12-21T08:00:00Z");
        when(clock.instant()).thenReturn(start);
        String file = UUID.randomUUID() + ".mp4";
        String url = "https://media.dev.localhost/ops-media/" + file;
        when(media.isUploadedUrl(url, true)).thenReturn(true);
        when(media.open(file)).thenReturn(new OpsMediaService.OpsMediaContent("video/mp4",
                new ByteArrayResource(new byte[] {1, 2, 3, 4})));
        var endpoint = new DevelopmentCourseMediaController(media, clock);
        var http = MockMvcBuilders.standaloneSetup(endpoint).build();
        var original = new CoursePlaybackView(UUID.randomUUID(), UUID.randomUUID(), url, 60, null);
        var link = endpoint.forLearner(original);
        assertThat(link.playUrl()).startsWith(DevelopmentCourseMediaController.PATH).doesNotContain(file);
        assertThat(link.lessonId()).isEqualTo(original.lessonId());
        http.perform(get(DevelopmentCourseMediaController.PATH + UUID.randomUUID())).andExpect(status().isNotFound());
        http.perform(get(link.playUrl()).header("Range", "bytes=1-2")).andExpect(status().isPartialContent())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(content().bytes(new byte[] {2, 3}));
        http.perform(get(link.playUrl())).andExpect(status().isOk());
        when(clock.instant()).thenReturn(start.plusSeconds(960));
        http.perform(get(link.playUrl())).andExpect(status().isNotFound());
        var external = new CoursePlaybackView(original.enrollmentId(), original.lessonId(),
                "https://cdn.example.com/lesson.mp4", 60, null);
        assertThat(endpoint.forLearner(external)).isSameAs(external);
    }
}
