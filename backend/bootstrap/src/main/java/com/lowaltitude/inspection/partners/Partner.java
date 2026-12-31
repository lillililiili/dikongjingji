package com.lowaltitude.inspection.partners;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;

final class Partner {
    private Partner() {}

    static final Set<String> BUSINESS = Set.of("品牌推广", "渠道合作", "培训机构合作");
    static final Set<String> FEEDBACK = Set.of("跟进中", "待补充", "初审通过", "暂不合作");

    record City(String code, String name, String province, boolean opened) {}
    record Card(UUID id, int version, String name, String kind, String cityCode, String summary) {}
    record Home(List<City> cities, List<Card> resources) {}
    record Resource(UUID id, int version, String name, String kind, String cityCode, String cityName, String summary,
                    String proof, LocalDate expires, String status, OffsetDateTime updated) {}
    record Save(UUID id, int version, String name, String kind, String cityCode, String summary,
                String proof, LocalDate expires, String status, boolean confirmed) {}
    record Receipt(UUID id, int version, String status) {}
    record Apply(UUID commandId, String kind, String cityCode, String contact, String phone, String company, String intro,
                 boolean consent, UUID resourceId, Integer resourceVersion) {
        @Override public String toString() { return "Partner.Apply[redacted]"; }
    }
    record Supplement(UUID id, int version, String reply) {
        @Override public String toString() { return "Partner.Supplement[redacted]"; }
    }
    record Follow(UUID id, int version, String status, String reply, String note) {
        @Override public String toString() { return "Partner.Follow[redacted]"; }
    }
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Step(int version, String status, String reply, String note, String actor, OffsetDateTime updated) {
        @Override public String toString() { return "Partner.Step[redacted]"; }
    }
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Lead(UUID id, int version, String kind, String cityName, String source, String contact, String phone,
                String company, String intro, String status, OffsetDateTime updated, List<Step> history) {
        @Override public String toString() { return "Partner.Lead[redacted]"; }
    }
    record Search(String query, String kind, String group, int page) {
        @Override public String toString() { return "Partner.Search[redacted]"; }
    }
    record Queue(List<Lead> items, Map<String,Integer> counts) {}
    record Mine(List<Lead> items, boolean hasMore) {}

    enum Error implements OpsError {
        INVALID(422, "请检查合作方向、意向城市和必填项"),
        CONTACT(422, "请填写有效手机号并同意本次联系"),
        RESOURCE(422, "请核实资源介绍、授权记录和展示有效期"),
        CITY(422, "请选择有效的展示城市"),
        HIDDEN(409, "该资源已更新或在本城不可用，请返回合作中心重新选择"),
        DUPLICATE(409, "已有相同申请，请到「我的申请」查看"),
        CHANGED(409, "进度或资源已变更，请刷新后重试"),
        MISSING(404, "未找到该记录"),
        CLOSED(404, "合作中心暂未开放");

        private final int status;
        private final String message;
        Error(int status, String message) { this.status = status; this.message = message; }
        public int httpStatus() { return status; }
        public String code() { return "PARTNER_" + name(); }
        public String message() { return message; }
        OpsException failure() { return new OpsException(this); }
    }

    static void require(boolean ok) {
        if (!ok) throw Error.INVALID.failure();
    }

    static String text(String value, int max, boolean required) {
        String clean = value == null ? "" : value.strip();
        require((!required || !clean.isBlank()) && clean.length() <= max && clean.indexOf(0) < 0);
        return clean;
    }

    static int offset(int page) {
        require(page >= 1 && page <= 1_000_000);
        return (page - 1) * 15;
    }
}
