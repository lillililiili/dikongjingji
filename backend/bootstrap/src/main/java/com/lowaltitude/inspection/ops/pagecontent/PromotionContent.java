package com.lowaltitude.inspection.ops.pagecontent;

import java.time.Instant;
import java.util.Objects;
import java.util.Set;

import com.lowaltitude.inspection.ops.common.OpsText;

/** The stable content of one draft or published revision. Dates are absolute instants; the desk displays Beijing time. */
public record PromotionContent(String layout, String title, String description, String tag, String actionLabel,
        String imageUrl, String imageAlt, String tone, Integer focusX, Integer focusY, String targetType,
        String targetId, Instant startsAt, Instant endsAt, boolean pinned) {
    private static final Set<String> TARGETS = Set.of("PRODUCT","CATEGORY","CHANNEL","ACTIVITY","VENUE","INSPECTION","PRO_SERVICE");

    public PromotionContent normalized() {
        if (!Set.of("LEGACY","CARD","POSTER").contains(Objects.toString(layout,""))
                || !TARGETS.contains(Objects.toString(targetType,""))
                || !Set.of("SKY","SUN","VIOLET","MINT").contains(Objects.toString(tone,""))) {
            throw new IllegalArgumentException("Invalid promotion layout, target type or tone");
        }
        return new PromotionContent(layout, multiline(title, 121), multiline(description, 241), text(tag,60),
                text(actionLabel,60), text(imageUrl, 1000), text(imageAlt, 180), tone, focus(focusX), focus(focusY),
                targetType, text(targetId,120), startsAt, endsAt, pinned);
    }

    PromotionContent withImage(String image) {
        return new PromotionContent(layout,title,description,tag,actionLabel,image,imageAlt,tone,focusX,focusY,
                targetType,targetId,startsAt,endsAt,pinned);
    }

    private static int focus(Integer value) {
        if (value == null) return 50;
        if (value < 0 || value > 100) throw new IllegalArgumentException("Invalid image focal point");
        return value;
    }

    private static String text(String value, int max) {
        return Objects.toString(OpsText.optional(value, max, "promotion"), "");
    }

    private static String multiline(String value, int max) {
        return Objects.toString(OpsText.multiline(value, max, "promotion"), "");
    }
}
