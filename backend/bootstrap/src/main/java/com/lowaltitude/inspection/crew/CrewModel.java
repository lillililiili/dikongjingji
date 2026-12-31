package com.lowaltitude.inspection.crew;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;

final class CrewModel {
    private CrewModel() {}

    enum Role {
        CUSTOMER("d.account_id"), PILOT("c.pilot_id"), PROVIDER("c.provider_id");
        private final String column;
        Role(String column) { this.column = column; }

        // 同一账号转到新机构后，旧安排仍归原机构。列表、详情和变更锁定必须按同一范围查找。
        String predicate(String parameter) {
            String owner = column + "=" + parameter;
            return this == PILOT ? owner + " AND " + CrewEligibility.eligible("c.pilot_id", "c.provider_id") : owner;
        }
    }

    record Actor(UUID account, Role role, UUID organization) {
        UUID scope() { return role == Role.PROVIDER ? organization : account; }
    }
    record Query(UUID demandId, UUID orderId, UUID reservationId, UUID taskId) {}
    record Command(UUID id, int rev, String action, UUID pilotId, String team, String reason) {}
    record Change(UUID id, boolean expired) {}
    record History(String text, Instant at) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Member(UUID id, UUID userId, String name, String realName, String license,
                  boolean active, List<String> skills, String bio) {}

    record Arrangement(UUID id, UUID demandId, UUID orderId, UUID reservationId, UUID taskId, String taskKind,
                       String taskLabel, String status, String label, String company, String name, String city,
                       String scope, int count, String team, String reason, Member pilot, Member candidate,
                       List<History> history, int rev, boolean canEdit, boolean canCoordinate, boolean canRespond,
                       boolean closed, String progress) {}

    record Page(String role, Arrangement item, List<Arrangement> items, List<Member> choices,
                int page, int size, int total, boolean hasMore, int pendingCount) {}

    enum Problem implements OpsError {
        STATE(409,"当前安排不允许此操作，请刷新后重试"),
        CHANGED(409,"作业安排已变化，请刷新后重试"),
        CANDIDATE_INVALID(409,"候选飞手已失效，已保留原主飞手，请联系服务商重新协调"),
        PILOT_INVALID(409,"请核对飞手在职状态、证照和所属机构"),
        KEY_CONFLICT(409,"该请求已处理，请刷新后重新操作"),
        CONTACT(422,"请勿填写联系方式或外部链接");

        private final int status;
        private final String message;
        Problem(int status, String message) { this.status = status; this.message = message; }
        public int httpStatus() { return status; }
        public String code() { return "CREW_" + name(); }
        public String message() { return message; }
        OpsException failure() { return new OpsException(this); }
    }
}
