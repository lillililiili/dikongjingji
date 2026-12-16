package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.ops.common.OpsError;

enum KnowledgeReviewError implements OpsError {
    STATUS_CONFLICT;

    public int httpStatus() { return 409; }
    public String code() { return "OPS_KNOWLEDGE_SUBMISSION_STATUS_CONFLICT"; }
    public String message() { return "投稿状态已变化，请刷新后重试"; }
}
