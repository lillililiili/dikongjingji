package com.lowaltitude.inspection.experience.application;

/** 体验记录的业务拒绝（S5-4）；对外的状态码和错误码由全局异常处理按 error 映射（契约 ExperienceErrorCode）。 */
public final class ExperienceRecordException extends RuntimeException {

    public enum Error {
        NOT_FOUND,
        FORBIDDEN,
        NOT_RECORDABLE
    }

    private final Error error;

    public ExperienceRecordException(Error error) {
        super(error.name());
        this.error = error;
    }

    public Error error() {
        return error;
    }
}
