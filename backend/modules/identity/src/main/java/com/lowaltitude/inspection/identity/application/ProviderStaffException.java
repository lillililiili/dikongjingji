package com.lowaltitude.inspection.identity.application;

/**
 * 工作台「员工账号管理」（契约 contracts/openapi-provider-staff.yaml 1.0.0）的业务拒绝。
 */
public final class ProviderStaffException extends RuntimeException {

    public enum Error {
        FORBIDDEN(403, "COMMON_FORBIDDEN", "只有本机构在用的机构管理员可以管理员工账号"),
        NOT_FOUND(404, "COMMON_NOT_FOUND", "员工账号不存在"),
        VERSION_CONFLICT(412, "STAFF_VERSION_CONFLICT", "员工资料已变更，请刷新后重试"),
        IDEMPOTENCY_CONFLICT(409, "STAFF_IDEMPOTENCY_KEY_REUSED", "幂等键已用于不同请求"),
        LOGIN_NAME_TAKEN(409, "STAFF_LOGIN_NAME_TAKEN", "登录账号名已被占用，请换一个"),
        LIMIT_EXCEEDED(409, "STAFF_LIMIT_EXCEEDED", "本机构员工账号已达 50 人上限"),
        LAST_ADMIN(409, "STAFF_LAST_ADMIN", "本机构至少需保留一名在用的机构管理员"),
        CANNOT_DISABLE_SELF(409, "STAFF_CANNOT_DISABLE_SELF", "不能停用当前正在登录的本人账号"),
        CANNOT_DELETE_SELF(409, "STAFF_CANNOT_DELETE_SELF", "不能删除当前正在登录的本人账号"),
        MUST_DISABLE_FIRST(409, "STAFF_MUST_DISABLE_FIRST", "请先停用该员工账号，再执行删除"),
        NOT_ACTIVE(409, "STAFF_NOT_ACTIVE", "请先启用该员工账号，再重置密码");

        private final int httpStatus;
        private final String code;
        private final String message;

        Error(int httpStatus, String code, String message) {
            this.httpStatus = httpStatus;
            this.code = code;
            this.message = message;
        }

        public int httpStatus() {
            return httpStatus;
        }

        public String code() {
            return code;
        }

        public String message() {
            return message;
        }
    }

    private final Error error;

    public ProviderStaffException(Error error) {
        super(error.name());
        this.error = error;
    }

    public Error error() {
        return error;
    }
}
