package com.lowaltitude.inspection.society;

import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import java.util.List;
import java.util.UUID;
import com.fasterxml.jackson.annotation.JsonInclude;

public final class Society {
    private Society() {}

    public enum Kind {
        LEADER, COUNCIL, UNIT, PERSON;

        public boolean person() { return this == LEADER || this == PERSON; }
    }

    public enum Action { SAVE, PUBLISH, MEMBER, REMOVE, MOVE }

    public enum Fault implements OpsError {
        INVALID(422, "请核对名称、地区和资料格式"),
        CONSENT(422, "公示前请确认已获本人授权"),
        MEDIA(422, "请重新上传平台图片"),
        MISSING(404, "学会或名单不可用"),
        STALE(409, "资料已更新，请刷新后重试");

        private final int status;
        private final String message;
        Fault(int status, String message) { this.status = status; this.message = message; }
        public int httpStatus() { return status; }
        public String message() { return message; }
        public String code() { return "SOCIETY_" + name(); }
        void require(boolean condition) { if (!condition) throw new OpsException(this); }
    }

    public record City(String code, String name, String province) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Member(UUID id, Kind kind, String name, String role, String org, String intro,
                         String logo, Boolean visible, Boolean consent) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Profile(UUID id, String name, String province, String cityCode, String city,
                          String intro, String contact, String logo, Boolean published, Integer version,
                          List<Member> members, Member hit) {}

    public record Page(List<Profile> items, List<City> cities, int total, int page, int size) {}
    public record Command(UUID requestId, UUID societyId, Integer version, String name, String intro,
                          String province, String cityCode, String contact, String logo, Boolean published,
                          UUID memberId, Kind kind, String role, String org, Boolean visible,
                          Boolean consent, Integer step) {}
    public record Receipt(UUID id, int version) {}

    static String clean(String value, int limit, boolean required) {
        String trimmed = value == null ? "" : value.strip();
        Fault.INVALID.require(trimmed.length() <= limit && (!required || !trimmed.isEmpty())
                && trimmed.indexOf(0) < 0);
        return trimmed;
    }
}
