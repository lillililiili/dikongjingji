package com.lowaltitude.inspection.experience.application.ops;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * 批量导入（S2-3，contracts/openapi-ops-import.yaml 的 VENUES 类）交给体验模块写的场馆、须知、可预约项目和场次、馆内设备。
 * 校验（必填、长度、枚举、编号引用、城市、机构）在导入工具里做完；场馆、项目的 ID 由导入工具的对照表定
 * （第二次导入同一编号是更新）。编码都是字符串（和模板一致），这里再按库的约束兜底。
 * 线上体验项目（模板 05f）不在这里：它由启动模块的 OnlineExperienceOpsService 维护。
 */
public final class VenueImport {

    private VenueImport() {
    }

    /**
     * 一个场馆。infoItems、devices 为 null 表示这一批没带那张表，原有的不动；给了（可以是空的）就整份替换。
     * 经纬度必须成对提供；未提供时，地址及城市保持不变的已有场馆沿用原坐标。
     */
    public record Venue(UUID venueId, String reference, UUID operatorId, String name, String coverUrl, String cityCode,
                        String address, Double longitude, Double latitude, String phone, String openingNote,
                        int sortOrder, String status, List<InfoItem> infoItems, List<Project> projects,
                        List<Device> devices) {
    }

    public record InfoItem(String label, String content, int sortOrder) {
    }

    /** 一个项目。sessions 为 null 表示这一批没带场次表，原有场次不动；给了就按开始时间对齐（见 VenueOpsService）。 */
    public record Project(UUID projectId, String reference, String name, int durationMinutes, Integer minAge,
                          int capacity, String limitNote, long priceAmountMinor, int sortOrder, String status,
                          List<Session> sessions) {
    }

    public record Session(OffsetDateTime startsAt, OffsetDateTime endsAt, int capacity, String status) {
    }

    /** productId 是库里商品的 ID（导入工具已经把编号换成 ID），可为空。 */
    public record Device(String category, String name, String summary, String imageUrl, String trialMode,
                         UUID productId, int sortOrder, String status) {
    }

    public enum Kind {
        VENUE,
        PROJECT
    }

    /** 写好的一个对象：最终的 ID（就是导入工具给的），新建还是更新。 */
    public record Written(Kind kind, String reference, UUID targetId, boolean created) {
    }
}
