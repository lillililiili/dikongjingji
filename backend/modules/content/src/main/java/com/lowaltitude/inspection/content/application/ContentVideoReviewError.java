package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.ops.common.OpsError;

/** 运营端视频审核的业务拒绝（契约 contracts/openapi-ops-video-review.yaml 的 OpsVideoReviewErrorCode）。 */
public enum ContentVideoReviewError implements OpsError {
    NOT_FOUND(404, OpsError.NOT_FOUND, "投稿不存在"),
    /** 只有待审核的能通过或退回，只有已通过的能下线。 */
    STATUS_CONFLICT(409, "OPS_VIDEO_SUBMISSION_STATUS_CONFLICT", "投稿当前的状态不能做这个操作");

    private final int status;
    private final String code;
    private final String message;

    ContentVideoReviewError(int status, String code, String message) {
        this.status = status;
        this.code = code;
        this.message = message;
    }

    @Override
    public int httpStatus() {
        return status;
    }

    @Override
    public String code() {
        return code;
    }

    @Override
    public String message() {
        return message;
    }
}
