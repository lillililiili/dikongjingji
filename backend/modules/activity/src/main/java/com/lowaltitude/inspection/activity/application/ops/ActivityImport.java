package com.lowaltitude.inspection.activity.application.ops;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * 批量导入（S2-3，contracts/openapi-ops-import.yaml 的 ACTIVITIES 类，模板 04、04b）交给活动模块写的活动和场次。
 * 校验（必填、长度、枚举、机构和城市引用、时间先后、收费活动必须有价格）在导入工具里做完；活动 ID 由导入工具的
 * 对照表定（第二次导入同一编号是更新）。场次没有编号，整份跟着活动给出，怎么对上原有场次由
 * {@link ActivityOpsService#importActivities} 定。编码都是字符串（和模板一致），库的 CHECK 约束兜底。
 */
public final class ActivityImport {

    private ActivityImport() {
    }

    /** 一个活动和它这一批的全部场次。经纬度为 WGS84 十进制度，两个都给才写位置。 */
    public record Activity(UUID activityId, String reference, UUID organizerId, UUID coOrganizerId, String type,
                           String title, String subtitle, String coverUrl, String cityCode, String venueName,
                           String venueAddress, Double venueLongitude, Double venueLatitude, String scheduleNote,
                           String priceMode, Long priceAmountMinor, Integer minAge, Integer maxAge,
                           String eligibilityNote, String seatNote, String refundNote, String status,
                           List<Session> sessions) {
    }

    /** 一个场次；status 为 ACTIVE / CANCELLED。 */
    public record Session(String label, OffsetDateTime startsAt, OffsetDateTime endsAt, OffsetDateTime checkInOpensAt,
                          OffsetDateTime enrollmentClosesAt, int capacity, String status) {
    }

    /** 写好的一个活动：最终的 ID，新建还是更新。 */
    public record Written(String reference, UUID activityId, boolean created) {
    }
}
