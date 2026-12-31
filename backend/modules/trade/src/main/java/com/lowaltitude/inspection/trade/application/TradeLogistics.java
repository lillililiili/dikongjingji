package com.lowaltitude.inspection.trade.application;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

public final class TradeLogistics {
    private TradeLogistics() {}

    public enum Sync { PENDING, ACTIVE, FINISHED, FAILED, INVALID, UNSUPPORTED, DISABLED }

    public enum Stage {
        SHIPPED, WAITING, COLLECTED, IN_TRANSIT, DELIVERING, READY_FOR_PICKUP, SIGNED,
        EXCEPTION, RETURNING, RETURNED, UPDATED
    }

    public record Event(UUID id, Stage stage, String description, Instant occurredAt) {}
    public record Summary(Sync sync, Event latest, Instant syncedAt) {}
    public record Detail(UUID orderId, String orderNo, UUID merchantId, String carrierName, String trackingNo,
                         Instant shippedAt, Summary summary, List<Event> events) {}

    /** 只匹配明确别名。商家仍可手填其他物流公司，不猜测运单归属。 */
    public enum Carrier {
        SF("shunfeng", "顺丰速运", "顺丰", "顺丰快递", "sf", "sf express"),
        ZTO("zhongtong", "中通快递", "中通", "zto"),
        YTO("yuantong", "圆通速递", "圆通", "圆通快递", "yto"),
        STO("shentong", "申通快递", "申通", "sto"),
        YUNDA("yunda", "韵达快递", "韵达", "韵达速递"),
        JD("jd", "京东物流", "京东快递", "京东"),
        EMS("ems", "邮政EMS", "中国邮政EMS"),
        POST("youzhengguonei", "邮政快递包裹", "邮政国内快递"),
        JT("jtexpress", "极兔速递", "极兔", "极兔快递"),
        DEPPON("debangwuliu", "德邦快递", "德邦", "德邦物流");

        public final String code;
        private final String name;
        private final List<String> aliases;

        Carrier(String code, String name, String... aliases) {
            this.code = code;
            this.name = name;
            this.aliases = List.of(aliases);
        }

        public static List<String> names() {
            return Arrays.stream(values()).map(c -> c.name).toList();
        }

        public static Carrier find(String value) {
            if (value == null) return null;
            String key = value.strip().toLowerCase(Locale.ROOT);
            for (Carrier c : values()) {
                if (c.code.equals(key) || c.name.equalsIgnoreCase(key)
                        || c.aliases.stream().anyMatch(key::equalsIgnoreCase)) return c;
            }
            return null;
        }
    }

    public static boolean needsPhone(String code) {
        return Carrier.SF.code.equals(code) || Carrier.ZTO.code.equals(code);
    }
}
