package com.lowaltitude.inspection.ops.pagecontent;

import com.lowaltitude.inspection.ops.common.OpsError;

enum PromotionError implements OpsError {
    INCOMPLETE(422,"请按提示补全轮播内容后再发布"),
    TARGET(422,"所选内容在这个城市无法推广，请重新选择"),
    PICTURE(422,"请选择业务主图或上传可用的轮播图片"),
    SCHEDULE(422,"请检查起止时间，结束时间应晚于开始时间且尚未到期"),
    PINNED(409,"本市已经发布固定首图，请编辑原首图或先将其下线"),
    LIMIT(409,"该时段已有 12 张轮播，请更换时间或下线其中一张"),
    ORDER(409,"轮播顺序或排期已变化，请刷新后重新排序"),
    NOT_DELETABLE(409,"展示中或待开始的轮播不能直接删除，请先下线"),
    OFFLINE(409,"该轮播当前未发布");

    private final int status;
    private final String message;
    PromotionError(int status, String message) { this.status = status; this.message = message; }
    public int httpStatus() { return status; }
    public String message() { return message; }
    public String code() { return "OPS_PROMOTION_" + name(); }
}
