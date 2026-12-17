package com.lowaltitude.inspection.ops.media;

import com.lowaltitude.inspection.ops.common.OpsError;

enum VideoProcessingError implements OpsError {
    VIDEO_INVALID(422, "无法读取视频，请更换视频"),
    VIDEO_DURATION(422, "视频时长需为 3 秒到 5 分钟"),
    VIDEO_BUSY(429, "视频处理繁忙，请稍后重试"),
    VIDEO_NOT_READY(409, "视频还没有处理完成"),
    VIDEO_TIMEOUT(503, "视频处理超时，请稍后重试"),
    VIDEO_UNAVAILABLE(503, "视频处理暂不可用，请稍后重试");

    private final int status;
    private final String message;

    VideoProcessingError(int status, String message) {
        this.status = status;
        this.message = message;
    }

    public int httpStatus() { return status; }
    public String code() { return name(); }
    public String message() { return message; }
}
