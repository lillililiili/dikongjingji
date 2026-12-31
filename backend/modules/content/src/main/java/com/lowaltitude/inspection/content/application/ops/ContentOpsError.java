package com.lowaltitude.inspection.content.application.ops;

import com.lowaltitude.inspection.ops.common.OpsError;

/** 运营端“发现内容”的业务拒绝（契约 OpsContentErrorCode）。 */
public enum ContentOpsError implements OpsError {
    NOT_FOUND(404, OpsError.NOT_FOUND, "资源不存在"),
    VERSION_CONFLICT(409, OpsError.VERSION_CONFLICT, "数据已被他人修改，请刷新后重试"),
    PUBLISH_INCOMPLETE(422, OpsError.PUBLISH_INCOMPLETE, "上线前还有必填项没填"),
    /** 城市不在平台城市目录里。 */
    CITY_UNKNOWN(422, "OPS_CITY_UNKNOWN", "城市不在平台城市目录里"),
    /** 作者不是在用的服务商类机构。 */
    AUTHOR_INVALID(422, "OPS_CONTENT_AUTHOR_INVALID", "请选择在用的服务商或商家"),
    /** 作者的资质没审核通过（身份迁移 V013 的 listing_suspended）。 */
    AUTHOR_NOT_QUALIFIED(409, "OPS_CONTENT_AUTHOR_NOT_QUALIFIED", "作者的资质还没审核通过，暂时不能上线"),
    /** 状态不允许这个操作（下线没上线的、上线已上线的）。 */
    STATUS_CONFLICT(409, "OPS_CONTENT_STATUS_CONFLICT", "内容当前的状态不能做这个操作"),
    SELECTION_MANAGED(409, "OPS_CONTENT_SELECTION_MANAGED", "授权稿件仅可撤回，请到 AI 选稿查看来源和审核记录"),
    NOT_DELETABLE(409, "OPS_CONTENT_NOT_DELETABLE", "请先下线内容再删除"),
    TARGET_DELETED(422, "OPS_CONTENT_TARGET_DELETED", "关联的对象已删除，请移除该关联");

    private final int status;
    private final String code;
    private final String message;

    ContentOpsError(int status, String code, String message) {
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
