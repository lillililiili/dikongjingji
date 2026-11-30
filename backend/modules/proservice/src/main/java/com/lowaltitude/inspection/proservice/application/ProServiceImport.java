package com.lowaltitude.inspection.proservice.application;

import java.util.List;
import java.util.UUID;

/**
 * 批量导入（S2-3，contracts/openapi-ops-import.yaml 的 SERVICES 类，模板 06g–06i）交给专业服务模块写的
 * 航拍、测绘、设备维护、技术支持服务。校验在导入工具里做完；服务 ID 由导入工具的对照表定（第二次导入同一编号是更新）。
 */
public final class ProServiceImport {

    private ProServiceImport() {
    }

    /**
     * 一个专业服务。cityCodes 跟着服务整份替换；items 为 null 表示这一批没带详情条目表，原有的不动，给了（可以是空的）
     * 就整份替换。status 按给的写（PUBLISHED / UNPUBLISHED）。
     */
    public record Service(UUID serviceId, String reference, UUID providerId, String type, String categoryCode,
                          String title, String summary, String priceMode, Long priceAmountMinor, String priceUnit,
                          String priceNote, String coverUrl, int sortOrder, String status, List<String> cityCodes,
                          List<Item> items) {
    }

    public record Item(String kind, String code, String label, String detail, int sortOrder) {
    }

    public record Written(String reference, UUID targetId, boolean created) {
    }
}
