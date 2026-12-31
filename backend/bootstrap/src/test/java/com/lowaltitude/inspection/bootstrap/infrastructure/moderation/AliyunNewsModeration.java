package com.lowaltitude.inspection.bootstrap.infrastructure.moderation;

import java.net.URI;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Check;
import com.lowaltitude.inspection.content.application.NewsIntelligence.Draft;

/** 标题正文与封面分别送审，任何一侧缺失回执、人工复核或存在风险都不能直发。 */
final class AliyunNewsModeration {
    private final AliyunGreenClient client;
    private final ObjectMapper mapper;

    AliyunNewsModeration(AliyunGreenClient client, ObjectMapper mapper) {
        this.client = client;
        this.mapper = mapper;
    }

    private static final int TEXT_LIMIT = 2000;
    private static final int OVERLAP = 96;

    Check inspect(Draft draft, String coverUrl) {
        var cover = image(coverUrl);
        if (cover == null) return new Check(false, null);
        Check text = inspectText(draft.title(), draft.body());
        if (!text.passed()) return text;
        Check image = reviewImage(cover);
        if (!image.passed() || text.traceId().equals(image.traceId())) return new Check(false, image.traceId());
        return new Check(true, text.traceId() + "/" + image.traceId());
    }

    /** 文本增强版 PLUS 单次最多 2000 字。分段时保留跨边界上下文，所有回执必须唯一且明确通过。 */
    Check inspectText(String title, String body) {
        String content = title + "\n" + body;
        var traces = new LinkedHashSet<String>();
        int start = 0;
        while (start < content.length()) {
            int end = Math.min(content.length(), start + TEXT_LIMIT);
            // 按更保守的 UTF-16 单元限长，首尾均避开代理对中间位置。
            if (end < content.length() && Character.isLowSurrogate(content.charAt(end))) end--;
            String id = UUID.randomUUID().toString();
            Check check = inspect("TextModerationPlus", "ugc_moderation_byllm_pro", id,
                    Map.of("content", content.substring(start, end), "dataId", id));
            if (!check.passed() || !traces.add(check.traceId())) return new Check(false, check.traceId());
            if (end == content.length()) break;
            start = end - OVERLAP;
            if (Character.isLowSurrogate(content.charAt(start))) start--;
        }
        return new Check(true, String.join("/", traces));
    }

    Check inspectImage(String coverUrl) {
        var cover = image(coverUrl);
        return cover == null ? new Check(false, null) : reviewImage(cover);
    }

    private static URI image(String coverUrl) {
        var cover = AliyunNewsIntelligence.remote(coverUrl);
        return cover != null && cover.getPath().matches("(?i).+\\.(jpg|jpeg|png|webp)") ? cover : null;
    }

    private Check reviewImage(URI cover) {
        String id = UUID.randomUUID().toString();
        return inspect("ImageModeration", "postImageCheckByVL", id,
                Map.of("imageUrl", cover.toASCIIString(), "dataId", id, "infoType", "textInImage"));
    }

    private Check inspect(String action, String service, String dataId, Map<String, String> parameters) {
        JsonNode root;
        try {
            root = client.call(action, Map.of("Service", service, "ServiceParameters", mapper.writeValueAsString(parameters)));
        } catch (JsonProcessingException ignored) {
            throw new IllegalStateException("Cannot encode news moderation request");
        }
        String trace = root.path("RequestId").textValue();
        JsonNode data = root.path("Data");
        if (!root.path("Code").isIntegralNumber() || root.path("Code").longValue() != 200
                || !AliyunNewsIntelligence.validId(trace) || !dataId.equals(data.path("DataId").textValue())) {
            return new Check(false, null);
        }
        boolean clean = "none".equals(data.path("RiskLevel").textValue())
                && data.findValues("RiskLevel").stream().allMatch(node -> "none".equals(node.textValue()))
                && data.findValues("ManualTaskId").isEmpty() && data.findValues("Suggestion").isEmpty()
                && !data.hasNonNull("Frame") && data.path("Result").isArray()
                && !data.hasNonNull("FrameNum");
        for (JsonNode item : data.path("Result")) {
            if (!"nonLabel".equals(item.path("Label").textValue())) clean = false;
        }
        var ocr = data.at("/Ext/TextInImage");
        if (ocr.hasNonNull("RiskWord") || ocr.hasNonNull("CustomText")) clean = false;
        return new Check(clean, trace);
    }
}
