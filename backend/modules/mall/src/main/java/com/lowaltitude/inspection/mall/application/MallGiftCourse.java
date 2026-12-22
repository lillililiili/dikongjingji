package com.lowaltitude.inspection.mall.application;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** 供给中承诺的线上课。仅供给管理可见尚未解绑的已下架课。 */
public record MallGiftCourse(UUID courseId, String title, Long priceAmountMinor, Integer validityDays, boolean listed) {
    public record Row(UUID offerId, UUID courseId, String title, Long priceAmountMinor, Integer validityDays,
                      boolean listed) {
    }

    static Map<UUID, List<MallGiftCourse>> byOffer(List<Row> rows) {
        Map<UUID, List<MallGiftCourse>> result = new HashMap<>();
        for (Row row : rows) {
            result.computeIfAbsent(row.offerId(), ignored -> new ArrayList<>())
                    .add(new MallGiftCourse(row.courseId(), row.title(), row.priceAmountMinor(),
                            row.validityDays(), row.listed()));
        }
        return result;
    }
}
