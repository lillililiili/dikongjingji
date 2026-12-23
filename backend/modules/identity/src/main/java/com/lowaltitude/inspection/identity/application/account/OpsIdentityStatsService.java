package com.lowaltitude.inspection.identity.application.account;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.OpsStatsExclusion;
import com.lowaltitude.inspection.identity.infrastructure.persistence.IdentityOpsStatsMapper;
import org.springframework.transaction.annotation.Transactional;

/**
 * 运营端首页“经营概览”里客户和机构的汇总数（契约 contracts/openapi-ops-dashboard.yaml 的口径）。
 * 区间都是 [from, to)，由调用方按北京时间自然日算好。
 */
public class OpsIdentityStatsService {

    public static final int TOP_CITIES = 8;

    private final IdentityOpsStatsMapper mapper;

    public OpsIdentityStatsService(IdentityOpsStatsMapper mapper) {
        this.mapper = mapper;
    }

    public record DayCount(LocalDate date, long count) {
    }

    public record CityCount(String cityCode, long count) {
    }

    public record QualifiedOrganization(UUID organizationId, String cityCode) {
    }

    @Transactional(readOnly = true)
    public List<QualifiedOrganization> qualifiedOrganizations(OpsStatsExclusion excluded) {
        return mapper.qualifiedOrganizations(excluded).stream()
                .map(row -> new QualifiedOrganization(row.organizationId(), row.cityCode())).toList();
    }

    public record Stats(long customers, long newCustomers, long newCustomersPrevious, long activeCustomers,
                        long enterprises, List<DayCount> dailyNewCustomers, long providers,
                        long qualificationReviewedProviders, long newProviders, long pendingQualifications) {
    }

    public long pendingQualifications() {
        return mapper.pendingQualifications();
    }

    @Transactional(readOnly = true)
    public List<CityCount> customersByCity(OpsStatsExclusion excluded) {
        return mapper.customersByCity(TOP_CITIES, excluded).stream()
                .map(row -> new CityCount(row.cityCode(), row.count())).toList();
    }

    @Transactional(readOnly = true)
    public Stats stats(OffsetDateTime from, OffsetDateTime to, OffsetDateTime previousFrom,
                       OpsStatsExclusion excluded) {
        if (!previousFrom.isBefore(from) || !from.isBefore(to)) {
            throw new IllegalArgumentException("period is invalid");
        }
        return new Stats(
                mapper.customers(excluded),
                mapper.newCustomers(from, to, excluded),
                mapper.newCustomers(previousFrom, from, excluded),
                mapper.activeCustomers(from, to, excluded),
                mapper.enterprises(excluded),
                mapper.dailyNewCustomers(from, to, excluded).stream()
                        .map(row -> new DayCount(row.day(), row.count())).toList(),
                mapper.providers(excluded),
                mapper.qualificationReviewedProviders(excluded),
                mapper.newProviders(from, to, excluded),
                pendingQualifications());
    }
}
