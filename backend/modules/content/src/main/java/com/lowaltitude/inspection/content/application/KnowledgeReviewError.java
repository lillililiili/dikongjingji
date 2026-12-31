package com.lowaltitude.inspection.content.application;

import com.lowaltitude.inspection.ops.common.OpsError;

enum KnowledgeReviewError implements OpsError {
    STATUS_CONFLICT(409, "OPS_KNOWLEDGE_SUBMISSION_STATUS_CONFLICT", "投稿状态已变化，请刷新后重试"),
    DRAFT_CONFLICT(409, "KNOWLEDGE_DRAFT_CONFLICT", "草稿已经修改或删除，请从我的发布重新打开"),
    DRAFT_LIMIT(429, "KNOWLEDGE_DRAFT_LIMIT", "最多保存 10 篇草稿，请先整理草稿"),
    PROOF_LIMIT(429, "KNOWLEDGE_PROOF_LIMIT", "24 小时内最多上传 12 张授权证明");

    private final int status;
    private final String code;
    private final String message;

    KnowledgeReviewError(int status, String code, String message) {
        this.status = status;
        this.code = code;
        this.message = message;
    }

    public int httpStatus() { return status; }
    public String code() { return code; }
    public String message() { return message; }
}
