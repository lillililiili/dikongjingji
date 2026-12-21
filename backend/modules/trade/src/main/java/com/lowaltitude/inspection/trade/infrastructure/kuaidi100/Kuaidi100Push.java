package com.lowaltitude.inspection.trade.infrastructure.kuaidi100;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Event;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Stage;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Sync;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper.Task;

/** 仅在签名与原订阅的快递公司、单号完全一致后解析轨迹。 */
public record Kuaidi100Push(Sync sync, List<Event> events) {
    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY);
    private static final DateTimeFormatter FORMAT = DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ss")
            .withResolverStyle(ResolverStyle.STRICT);
    private static final ZoneId CHINA = ZoneId.of("Asia/Shanghai");

    public static Kuaidi100Push verify(Task task, String param, String sign) {
        if (param == null || param.length() > 131072 || sign == null || !sign.matches("[0-9A-F]{32}")) return null;
        try {
            String signed = param + task.salt().toString().replace("-", "");
            byte[] expected = MessageDigest.getInstance("MD5").digest(signed.getBytes(StandardCharsets.UTF_8));
            if (!MessageDigest.isEqual(expected, HexFormat.of().parseHex(sign))) return null;
            JsonNode root = JSON.readTree(param);
            JsonNode result = root.path("lastResult");
            if (!task.carrierCode().equals(result.path("com").asText())
                    || !task.trackingNo().equals(result.path("nu").asText())) return null;
            Sync sync = switch (root.path("status").asText()) {
                case "shutdown" -> Sync.FINISHED;
                case "abort" -> Sync.FAILED;
                case "polling", "updateall" -> Sync.ACTIVE;
                default -> null;
            };
            JsonNode data = result.path("data");
            if (sync == null || data.size() > 400 || (!data.isArray() && !(sync == Sync.FAILED
                    && (data.isNull() || data.isMissingNode())))) return null;
            List<Event> events = new ArrayList<>();
            for (int i = 0; i < data.size(); i++) {
                JsonNode scan = data.get(i);
                String time = scan.path("ftime").asText("");
                if (time.isBlank()) time = scan.path("time").asText("");
                Instant at = LocalDateTime.parse(time, FORMAT).atZone(CHINA).toInstant();
                String code = scan.path("statusCode").asText("");
                if (code.isBlank() && i == 0) code = result.path("state").asText("");
                Stage stage = stage(code);
                String text = describe(stage, code, scan);
                String key = task.orderId() + "|" + at + "|" + stage + "|" + text;
                UUID id = UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8));
                events.add(new Event(id, stage, text, at));
            }
            if (events.isEmpty() && sync == Sync.FINISHED) return null;
            return new Kuaidi100Push(sync, List.copyOf(events));
        } catch (JsonProcessingException | DateTimeException | IllegalArgumentException ex) {
            return null;
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static Stage stage(String code) {
        return switch (code) {
            case "101", "102" -> Stage.WAITING;
            case "1", "103" -> Stage.COLLECTED;
            case "0", "1001", "1002", "1003", "7", "8", "10", "11", "12" -> Stage.IN_TRANSIT;
            case "5" -> Stage.DELIVERING;
            case "501" -> Stage.READY_FOR_PICKUP;
            case "3", "301", "302", "303", "304" -> Stage.SIGNED;
            case "6" -> Stage.RETURNING;
            case "4", "14" -> Stage.RETURNED;
            case "2", "13", "201", "202", "203", "204", "205", "206", "207", "208", "209", "210", "401" -> Stage.EXCEPTION;
            default -> Stage.UPDATED;
        };
    }

    // 不透传 context。只取结构化行政区名和可验证的动作，避免携带签收人、电话、取件码和门牌。
    private static String describe(Stage stage, String code, JsonNode scan) {
        String place = scan.path("areaName").asText("").replace('，', ',');
        if (!place.matches("[\\p{IsHan}]{2,16}[省市区县州盟旗](,[\\p{IsHan}]{2,16}[市区县州盟旗]){0,2}")) place = "";
        place = place.replace(",", "");
        return switch (stage) {
            case WAITING -> "承运商已接单，等待揽收";
            case COLLECTED -> place.isEmpty() ? "快递公司已揽收" : "快件已在" + place + "揽收";
            case IN_TRANSIT -> {
                String context = scan.path("context").asText("");
                if (place.isEmpty()) yield "快件正在运输途中";
                if (context.contains("离开") || context.contains("已发出")) yield "快件已离开" + place;
                if (context.contains("到达") || context.contains("抵达")) yield "快件已到达" + place;
                yield "快件运输中 · " + place;
            }
            case DELIVERING -> "快递员正在派送，请留意来电";
            case READY_FOR_PICKUP -> "快件已送到快递柜或驿站，请留意取件通知";
            case SIGNED -> "承运商已记录签收，请核对包裹";
            case RETURNING -> "快件正在退回寄件人";
            case RETURNED -> "快件已退回";
            case EXCEPTION -> switch (code) {
                case "201" -> "快件超时未签收";
                case "202" -> "物流信息长时间未更新";
                case "203" -> "收件人拒收，等待处理";
                case "205" -> "快件在柜或驿站超时未取";
                case "206" -> "快递员未能联系到收件人";
                case "207" -> "地址超出派送范围";
                case "208" -> "快件滞留在网点";
                case "209" -> "承运商报告快件破损";
                case "210", "401" -> "运单已撤销";
                default -> "快件出现异常，请联系商家核实";
            };
            default -> place.isEmpty() ? "承运商更新了物流记录" : "物流记录更新 · " + place;
        };
    }
}
