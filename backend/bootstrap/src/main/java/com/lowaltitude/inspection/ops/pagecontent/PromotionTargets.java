package com.lowaltitude.inspection.ops.pagecontent;

import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.PromotionTargetMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.PromotionTargetMapper.Query;
import com.lowaltitude.inspection.content.infrastructure.persistence.PromotionTargetMapper.Row;
import com.lowaltitude.inspection.media.DevelopmentMediaPath;
import com.lowaltitude.inspection.ops.common.OpsText;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Service;

/** 按客户实际可访问的业务对象为轮播提供名称、封面和稳定去向。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class PromotionTargets {
    public record Option(String id, String name, String imageUrl, String detail) {}
    /** One request can validate several slides against the same directory snapshot. */
    public record CityScope(String cityCode, boolean selectable, boolean localServicesOpen) {}

    private enum Type { PRODUCT, CATEGORY, CHANNEL, ACTIVITY, VENUE, INSPECTION, PRO_SERVICE }
    private static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Shanghai");
    // 场馆详情给客户展示今天起的七个北京日期。
    private static final int VENUE_DAY_COUNT = 7;
    private static final List<Option> CHANNELS = List.of(
            option("MALL", "商城", "商城商品列表"), option("SERVICE", "专业服务", "专业服务频道"),
            option("ACTIVITY", "赛事研学", "赛事研学频道"), option("EXPERIENCE", "体验", "体验频道"));
    private static final List<Option> CATEGORIES = List.of(
            option("ROBOT", "机器人", "商城分类"), option("PARTS", "配件", "商城分类"),
            option("RENTAL", "租赁", "商城分类"), option("DRONE", "无人机", "商城分类"),
            option("COURSE", "课程", "商城分类"));

    private final PromotionTargetMapper targets;
    private final Clock clock;
    private final boolean development;

    public PromotionTargets(PromotionTargetMapper targets, Clock clock, Environment environment) {
        this.targets = targets;
        this.clock = clock;
        this.development = environment.acceptsProfiles(Profiles.of("dev"));
    }

    public List<Option> search(String city, String type, String query) {
        return searchAt(city, type, query, clock.instant());
    }

    public List<Option> searchAt(String city, String type, String query, Instant at) {
        Type targetType = OpsText.enumValue(Type.class, type, "推广对象类型");
        return options(cityScope(city), targetType, null, OpsText.optional(query, 100, "搜索词"), at);
    }

    public Option find(String city, String type, String id) {
        return findAt(city, type, id, clock.instant());
    }

    public boolean localServicesOpen(String city) {
        return cityScope(city).localServicesOpen();
    }

    public CityScope cityScope(String city) {
        if (city == null || !city.matches("[A-Z0-9]{4,16}")) throw new IllegalArgumentException("城市编码无效");
        var status = targets.cityStatus(city);
        return new CityScope(city, status != null, "OPEN".equals(status));
    }

    /** 定时发布时可按投放开始时的报名截止时间和可预约日期窗口核对。 */
    public Option findAt(String city, String type, String id, Instant at) {
        return findAt(cityScope(city), type, id, at);
    }

    public Option findAt(CityScope scope, String type, String id, Instant at) {
        if (type == null || id == null || id.isBlank()) return null;
        Type targetType;
        try {
            targetType = Type.valueOf(type);
        } catch (IllegalArgumentException unsupported) {
            return null;
        }
        return options(scope, targetType, id, null, at).stream().findFirst().orElse(null);
    }

    private List<Option> options(CityScope scope, Type type, String id, String keyword, Instant at) {
        if (!scope.selectable()) return List.of();
        boolean open = scope.localServicesOpen();
        if (type == Type.CHANNEL) {
            return matches(CHANNELS, id, keyword).stream()
                    .filter(channel -> open || channel.id().equals("MALL") || channel.id().equals("EXPERIENCE"))
                    .toList();
        }
        if (!open && type != Type.CATEGORY && type != Type.PRODUCT) return List.of();
        String shelf = open ? "CITY" : "NATIONWIDE";
        if (type == Type.CATEGORY) {
            var requested = matches(CATEGORIES, id, keyword);
            if (requested.isEmpty()) return List.of();
            var available = targets.categories(scope.cityCode(), shelf, id == null ? "ALL" : id);
            return requested.stream().filter(o -> available.contains(o.id())).toList();
        }
        UUID objectId = null;
        if (id != null) {
            try {
                objectId = UUID.fromString(id);
            } catch (IllegalArgumentException invalidId) {
                return List.of();
            }
            if (!objectId.toString().equalsIgnoreCase(id)) return List.of();
        }
        var localTime = at.atZone(BUSINESS_ZONE);
        var venueEnd = localTime.toLocalDate().plusDays(VENUE_DAY_COUNT).atStartOfDay(BUSINESS_ZONE);
        var query = new Query(scope.cityCode(), shelf, objectId, keyword, localTime.toOffsetDateTime(), venueEnd.toOffsetDateTime());
        List<Row> rows = switch (type) {
            case PRODUCT -> targets.products(query);
            case ACTIVITY -> targets.activities(query);
            case VENUE -> targets.venues(query);
            case INSPECTION -> targets.inspectionServices(query);
            case PRO_SERVICE -> targets.professionalServices(query);
            default -> throw new IllegalStateException("目标类型没有对应的查询");
        };
        return rows.stream().map(row -> new Option(row.id().toString(), row.name(),
                image(row.imageUrl()), kindLabel(row.kind()))).toList();
    }

    private static Option option(String id, String name, String detail) {
        return new Option(id, name, null, detail);
    }

    private static List<Option> matches(List<Option> choices, String id, String keyword) {
        var word = keyword == null ? "" : keyword.toLowerCase(Locale.ROOT);
        return choices.stream().filter(o -> id == null || o.id().equals(id))
                .filter(o -> o.name().contains(word) || o.id().toLowerCase(Locale.ROOT).contains(word)).toList();
    }

    private static String kindLabel(String kind) {
        return switch (kind) {
            case "BUY" -> "标价购买";
            case "INQUIRY" -> "可询价";
            case "RENT" -> "可租赁";
            case "CONTEST" -> "赛事报名";
            case "TRAINING" -> "培训报名";
            case "STUDY_TOUR" -> "研学报名";
            case "OPEN_DAY" -> "体验日报名";
            case "VENUE" -> "到馆预约";
            case "INSPECTION" -> "巡检服务";
            case "AERIAL" -> "航拍服务";
            case "SURVEY" -> "测绘服务";
            case "MAINTENANCE" -> "设备维护";
            case "TECH_SUPPORT" -> "技术支持";
            default -> kind;
        };
    }

    private String image(String value) {
        if (value == null || value.isBlank()) return null;
        if (DevelopmentMediaPath.matches(value)) return development && !value.endsWith(".mp4") ? value : null;
        try {
            var uri = URI.create(value.strip());
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null ? uri.toString() : null;
        } catch (IllegalArgumentException invalidMedia) {
            return null;
        }
    }
}
