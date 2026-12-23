package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.lowaltitude.inspection.content.application.VideoAutoReview.Decision;
import com.lowaltitude.inspection.content.application.VideoAutoReview.Item;
import com.lowaltitude.inspection.content.application.VideoAutoReview.Result;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class AliyunVideoAutoReviewTest {
    private static final UUID ID = UUID.randomUUID();
    private static final String COVER = "https://media.example.com/1.jpg";
    private static final String VIDEO = "https://media.example.com/1.mp4";
    private static final Item START = new Item(ID, "课堂", "编程&操控", VIDEO, COVER, null);
    private static final Item POLL = new Item(ID, "课堂", "编程&操控", VIDEO, COVER, "ali:t1");
    private final ObjectMapper json = new ObjectMapper();
    private final AliyunGreenClient client = mock(AliyunGreenClient.class);
    private final AliyunVideoAutoReview review = new AliyunVideoAutoReview(client, json);

    private ObjectNode success(String action) {
        ObjectNode response = json.createObjectNode().put("Code", "200");
        when(client.call(eq(action), anyMap())).thenReturn(response);
        return response.putObject("Data").put("DataId", ID.toString());
    }

    private ObjectNode finished() {
        ObjectNode data = success("VideoModerationResult").put("TaskId", "t1").put("RiskLevel", "none");
        data.putObject("FrameResult").put("RiskLevel", "none");
        data.putObject("AudioResult").put("RiskLevel", "none");
        return data;
    }

    @Test
    void submissionDoesNotPublishUntilItsOwnVideoAudioAndFrameResultsAreClear() throws Exception {
        success("TextModerationPlus").put("RiskLevel", "none");
        success("ImageModeration").put("RiskLevel", "none");
        success("VideoModeration").put("TaskId", "t1");
        assertThat(review.inspect(START)).isEqualTo(new Result(Decision.WAIT, "ali:t1"));
        verifyRequest("TextModerationPlus", "ugc_moderation_byllm_pro",
                Map.of("dataId", ID.toString(), "content", "课堂\n编程&操控"));
        verifyRequest("ImageModeration", "baselineCheck", Map.of("dataId", ID.toString(), "imageUrl", COVER));
        verifyRequest("VideoModeration", "videoDetection", Map.of("dataId", ID.toString(), "url", VIDEO));
        finished();
        assertThat(review.inspect(POLL).decision()).isEqualTo(Decision.PASS);
        verifyRequest("VideoModerationResult", "videoDetection", Map.of("taskId", "t1"));
        verifyNoMoreInteractions(client);
    }

    private void verifyRequest(String action, String service, Map<String, String> parameters) throws Exception {
        verify(client).call(eq(action), org.mockito.ArgumentMatchers.argThat(fields -> {
            try {
                return service.equals(fields.get("Service"))
                        && json.valueToTree(parameters).equals(json.readTree(fields.get("ServiceParameters")));
            } catch (Exception invalid) {
                return false;
            }
        }));
    }

    @Test
    void noCoverOrCaptionRequiredAndNoBlankOrMismatchedTaskAccepted() {
        Item bare = new Item(ID, "课堂", null, VIDEO, null, null);
        success("TextModerationPlus").put("RiskLevel", "none");
        ObjectNode task = success("VideoModeration");
        assertThat(review.inspect(bare).decision()).isEqualTo(Decision.UNAVAILABLE);
        task.put("TaskId", "t1").put("DataId", "other");
        assertThat(review.inspect(bare).decision()).isEqualTo(Decision.UNAVAILABLE);
        task.put("DataId", ID.toString());
        assertThat(review.inspect(bare).decision()).isEqualTo(Decision.WAIT);
    }

    @Test
    void textAndCoverStopAtTheFirstRisk() {
        ObjectNode text = success("TextModerationPlus").put("RiskLevel", "low");
        assertThat(review.inspect(START).decision()).isEqualTo(Decision.REVIEW);
        verify(client).call(eq("TextModerationPlus"), anyMap());
        verifyNoMoreInteractions(client);
        text.put("RiskLevel", "none");
        success("ImageModeration").put("RiskLevel", "none").put("ManualTaskId", "m1");
        assertThat(review.inspect(START).decision()).isEqualTo(Decision.REVIEW);
    }

    @ParameterizedTest
    @ValueSource(ints = {280, 288})
    void queuedOrProcessingKeepsTheExistingId(int code) {
        ObjectNode response = json.createObjectNode().put("Code", code);
        when(client.call(eq("VideoModerationResult"), anyMap())).thenReturn(response);
        assertThat(review.inspect(POLL)).isEqualTo(new Result(Decision.WAIT, "ali:t1"));
        response.putObject("Data").put("TaskId", "other");
        assertThat(review.inspect(POLL).decision()).isEqualTo(Decision.UNAVAILABLE);
    }

    @Test
    void otherProviderTasksNeverSentToGreen() {
        assertThat(review.inspect(new Item(ID, "标题", null, VIDEO, null, "old-id")).decision())
                .isEqualTo(Decision.UNAVAILABLE);
        verifyNoInteractions(client);
    }

    @ParameterizedTest
    @ValueSource(strings = {"DataId", "TaskId", "FrameResult", "AudioResult", "RiskLevel"})
    void missingEvidenceIsNeverApproval(String field) {
        finished().remove(field);
        assertThat(review.inspect(POLL).decision()).isEqualTo(Decision.UNAVAILABLE);
    }

    @ParameterizedTest
    @ValueSource(strings = {"TaskId", "DataId"})
    void ignoresUnrelatedResults(String field) {
        finished().put(field, "other");
        assertThat(review.inspect(POLL).decision()).isEqualTo(Decision.UNAVAILABLE);
    }

    @Test
    void checksFrameAndAudioEvenIfOverallLooksSafe() {
        ObjectNode data = finished();
        ((ObjectNode) data.path("FrameResult")).put("RiskLevel", "medium");
        assertThat(review.inspect(POLL).decision()).isEqualTo(Decision.REVIEW);
        ((ObjectNode) data.path("FrameResult")).put("RiskLevel", "none");
        ((ObjectNode) data.path("AudioResult")).putArray("SliceDetails").addObject().put("RiskLevel", "high");
        assertThat(review.inspect(POLL).decision()).isEqualTo(Decision.REVIEW);
    }

    @Test
    void businessFailureOverridesApparentlyClearData() {
        ObjectNode resp = json.createObjectNode().put("Code", 500);
        resp.set("Data", finished());
        when(client.call(eq("VideoModerationResult"), anyMap())).thenReturn(resp);
        assertThat(review.inspect(POLL).decision()).isEqualTo(Decision.UNAVAILABLE);
    }
}
