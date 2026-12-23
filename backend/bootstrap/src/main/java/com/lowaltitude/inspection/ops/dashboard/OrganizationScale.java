package com.lowaltitude.inspection.ops.dashboard;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.BinaryOperator;
import java.util.stream.Stream;

import com.lowaltitude.inspection.identity.application.account.OpsIdentityStatsService;
import com.lowaltitude.inspection.identity.application.account.OpsIdentityStatsService.CityCount;
import com.lowaltitude.inspection.identity.application.account.OpsIdentityStatsService.QualifiedOrganization;
import com.lowaltitude.inspection.identity.domain.OpsOrganizationEntry;

/** 每类业务按机构去重。跨目录取最早的一条有效记录，缺少日期或城市时只省略对应维度。 */
record OrganizationScale(long total, long added, Map<LocalDate, Long> daily, List<CityCount> cities) {

    static OrganizationScale count(List<QualifiedOrganization> qualified, Set<UUID> disabled,
                                   Stream<OpsOrganizationEntry> entries, LocalDate from, LocalDate to) {
        Map<UUID, LocalDate> earliest = new HashMap<>();
        entries.forEach(entry -> earliest.merge(entry.organizationId(),
                entry.entryDate() == null ? LocalDate.MAX : entry.entryDate(), BinaryOperator.minBy(LocalDate::compareTo)));
        long total = 0;
        Map<LocalDate, Long> daily = new HashMap<>();
        Map<String, Long> byCity = new HashMap<>();
        for (var org : qualified) {
            LocalDate date = earliest.get(org.organizationId());
            if (date == null || disabled.contains(org.organizationId())) {
                continue;
            }
            total++;
            if (!date.isBefore(from) && !date.isAfter(to)) {
                daily.merge(date, 1L, Long::sum);
            }
            if (org.cityCode() != null && !org.cityCode().isBlank()) {
                byCity.merge(org.cityCode(), 1L, Long::sum);
            }
        }
        var ranked = byCity.entrySet().stream()
                .map(row -> new CityCount(row.getKey(), row.getValue()))
                .sorted(Comparator.comparingLong(CityCount::count).reversed().thenComparing(CityCount::cityCode))
                .limit(OpsIdentityStatsService.TOP_CITIES).toList();
        return new OrganizationScale(total, daily.values().stream().mapToLong(Long::longValue).sum(), daily, ranked);
    }
}
