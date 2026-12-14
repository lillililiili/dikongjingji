package com.lowaltitude.inspection.experience.application.ops;

import com.lowaltitude.inspection.ops.common.OpsError;

/** 运营端“场馆与设备”的业务拒绝（契约 openapi-ops-venue.yaml 的 OpsVenueErrorCode）。 */
public enum VenueOpsError implements OpsError {
    NOT_FOUND(404, OpsError.NOT_FOUND, "资源不存在"),
    VERSION_CONFLICT(409, OpsError.VERSION_CONFLICT, "数据已被他人修改，请刷新后重试"),
    PUBLISH_INCOMPLETE(422, OpsError.PUBLISH_INCOMPLETE, "上线前还有必填项没填"),
    HAS_ACTIVE_BOOKINGS(409, "OPS_VENUE_HAS_ACTIVE_BOOKINGS", "还有待付款或待到馆的预约，请先处理预约再删除"),
    REFERENCED(409, "OPS_VENUE_REFERENCED", "请先移除场馆在内容、专题或直播中的关联"),
    DRAFT_NOT_DELETABLE(409, "OPS_EXPERIENCE_DRAFT_NOT_DELETABLE", "请先下线该体验项目，并解除与未删除课程的试听绑定后再删除"),
    SOFTWARE_TRIAL_RETIRED(409, "OPS_SOFTWARE_TRIAL_RETIRED", "仅计时的软件试用已停用，历史项目可在后台查看"),
    STATUS_CONFLICT(409, "OPS_VENUE_STATUS_CONFLICT", "当前状态不能做这个操作"),
    OPERATOR_INVALID(422, "OPS_VENUE_OPERATOR_INVALID", "运营机构不存在、已停用或不是服务商机构"),
    OPERATOR_NOT_QUALIFIED(409, "OPS_VENUE_OPERATOR_NOT_QUALIFIED", "场馆运营机构资质审核通过前不能上线"),
    CITY_UNKNOWN(422, "OPS_CITY_UNKNOWN", "城市不在平台城市目录里"),
    PRODUCT_UNKNOWN(422, "OPS_VENUE_PRODUCT_UNKNOWN", "关联的商品不存在，或在场馆所在城市没有在售"),
    SESSION_STARTED(409, "OPS_VENUE_SESSION_STARTED", "场次已经开始，不能再改"),
    SESSION_HAS_BOOKINGS(409, "OPS_VENUE_SESSION_HAS_BOOKINGS", "场次已有预约，不能取消或修改起止时间"),
    SESSION_DUPLICATE(409, "OPS_VENUE_SESSION_DUPLICATE", "同一项目在这个开始时间已有场次"),
    SESSION_CAPACITY_BELOW_BOOKED(409, "OPS_VENUE_CAPACITY_BELOW_BOOKED", "场次名额不能小于已占名额"),
    TOO_MANY_SESSIONS(422, "OPS_VENUE_TOO_MANY_SESSIONS", "一次最多生成 200 场");

    private final int status;
    private final String code;
    private final String message;

    VenueOpsError(int status, String code, String message) {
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
