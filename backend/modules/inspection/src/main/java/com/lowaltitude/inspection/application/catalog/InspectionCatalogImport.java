package com.lowaltitude.inspection.application.catalog;

import java.util.List;
import java.util.UUID;

/**
 * 批量导入（S2-3，contracts/openapi-ops-import.yaml 的 SERVICES 类，模板 06–06f）交给巡检模块写的服务商资料和巡检服务。
 * 校验（必填、长度、枚举、机构和城市存在）在导入工具里做完；服务 ID 由导入工具的对照表定（第二次导入同一编号是更新）。
 * 编码都是字符串（和模板一致），这里再按库的约束兜底。
 */
public final class InspectionCatalogImport {

    private InspectionCatalogImport() {
    }

    /** 服务商资料：机构没有这一行就新建一行在用的，有了就只更新三列，不改在用 / 停用。 */
    public record ProviderProfile(UUID organizationId, String organizationCode, String logoUrl,
                                  String certificationLabel, String teamDescription) {
    }

    /**
     * 一个巡检服务。cities、methodCodes 跟着服务整份替换；detailItems、bookingItems 为 null 表示这一批没带那张表，
     * 原有的不动；给了（可以是空的）就整份替换。status 按给的写（ACTIVE / DISABLED）。
     */
    public record Service(UUID serviceId, String reference, UUID providerId, String serviceNo, String title,
                          String categoryCode, String summary, String coverUrl, String cityCode, String priceMode,
                          Long startingAmountMinor, String unitCode, String unitLabel, String priceNote,
                          String availability, String primaryAction, String cancellationNote, boolean includesReport,
                          String status, List<ServiceCity> cities, List<String> methodCodes,
                          List<DetailItem> detailItems, List<BookingItem> bookingItems) {
    }

    /** 可服务城市和距离排序用的中心点（WGS84 十进制度）。 */
    public record ServiceCity(String cityCode, double centerLongitude, double centerLatitude) {
    }

    public record DetailItem(String sectionType, String itemCode, String title, String description, String imageUrl,
                             int displayOrder) {
    }

    public record BookingItem(String itemCode, String itemLabel, String description, int displayOrder) {
    }

    public enum Kind {
        PROVIDER_PROFILE,
        SERVICE
    }

    /** 写好的一个对象：服务商资料的 reference 是机构编码、targetId 是机构 ID；服务的是 service_ref 和服务 ID。 */
    public record Written(Kind kind, String reference, UUID targetId, boolean created) {
    }
}
