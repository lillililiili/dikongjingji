package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import java.util.Map;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.VideoAutoReview;

/** 先同步检测文案和可选封面，再异步检测视频。已存任务只查询结果，不重复提交或计费。 */
public final class AliyunVideoAutoReview implements VideoAutoReview {

    private static final String SERVICE = "videoDetection";
    // 隔离其他提供方遗留的任务号，防止切换后串单。
    private static final String PREFIX = "ali:";
    private static final Result UNAVAILABLE = new Result(Decision.UNAVAILABLE, null);
    private static final Result REVIEW = new Result(Decision.REVIEW, null);
    private static final Result PASS = new Result(Decision.PASS, null);
    private final AliyunGreenClient client;
    private final ObjectMapper mapper;

    public AliyunVideoAutoReview(AliyunGreenClient client, ObjectMapper mapper) {
        this.client = client;
        this.mapper = mapper;
    }

    @Override
    public Result inspect(Item item) {
        String id = item.submissionId().toString();
        if (item.taskId() != null) {
            return poll(id, item.taskId());
        }
        String text = item.title() + (item.caption() == null ? "" : "\n" + item.caption());
        Result words = check(call("TextModerationPlus", "ugc_moderation_byllm_pro",
                Map.of("content", text, "dataId", id)), id, null);
        if (words.decision() != Decision.PASS) {
            return words;
        }
        if (item.coverUrl() != null) {
            Result cover = check(call("ImageModeration", "baselineCheck",
                    Map.of("imageUrl", item.coverUrl(), "dataId", id)), id, null);
            if (cover.decision() != Decision.PASS) {
                return cover;
            }
        }
        JsonNode response = call("VideoModeration", SERVICE, Map.of("url", item.videoUrl(), "dataId", id));
        JsonNode data = response.path("Data");
        if (!success(response) || !id.equals(data.path("DataId").textValue())) {
            return UNAVAILABLE;
        }
        if (requiresReview(data)) {
            return REVIEW;
        }
        String task = data.path("TaskId").textValue();
        if (task == null || task.isBlank() || task.length() + PREFIX.length() > 128) {
            return UNAVAILABLE;
        }
        return new Result(Decision.WAIT, PREFIX + task);
    }

    private Result poll(String id, String storedTask) {
        if (!storedTask.startsWith(PREFIX) || storedTask.substring(PREFIX.length()).isBlank()) {
            return UNAVAILABLE;
        }
        String task = storedTask.substring(PREFIX.length());
        JsonNode response = call("VideoModerationResult", SERVICE, Map.of("taskId", task));
        String code = response.path("Code").asText();
        if ("280".equals(code) || "288".equals(code)) {
            JsonNode data = response.path("Data");
            if ((data.has("TaskId") && !task.equals(data.path("TaskId").textValue()))
                    || (data.has("DataId") && !id.equals(data.path("DataId").textValue()))) {
                return UNAVAILABLE;
            }
            return requiresReview(data) ? REVIEW : new Result(Decision.WAIT, storedTask);
        }
        return check(response, id, task);
    }

    private static Result check(JsonNode response, String id, String task) {
        JsonNode data = response.path("Data");
        if (!success(response) || !id.equals(data.path("DataId").textValue())
                || (task != null && !task.equals(data.path("TaskId").textValue()))) {
            return UNAVAILABLE;
        }
        if (requiresReview(data)) {
            return REVIEW;
        }
        // 默认只返回风险分片。无风险时分片可以为空，但各项汇总结论必须明确。
        if (!clear(data) || (task != null && (!clear(data.path("FrameResult")) || !clear(data.path("AudioResult"))))) {
            return UNAVAILABLE;
        }
        return PASS;
    }

    private static boolean clear(JsonNode data) {
        return "none".equals(data.path("RiskLevel").textValue());
    }

    private static boolean requiresReview(JsonNode data) {
        return data.findValues("ManualTaskId").stream().anyMatch(value -> !value.asText("").isBlank())
                || data.findValues("RiskLevel").stream().anyMatch(value -> !"none".equals(value.textValue()));
    }

    private static boolean success(JsonNode response) {
        return "200".equals(response.path("Code").asText());
    }

    private JsonNode call(String action, String service, Map<String, String> parameters) {
        try {
            return client.call(action, Map.of("Service", service,
                    "ServiceParameters", mapper.writeValueAsString(parameters)));
        } catch (JsonProcessingException failure) {
            throw new IllegalStateException("Cannot encode Green parameters");
        }
    }
}
