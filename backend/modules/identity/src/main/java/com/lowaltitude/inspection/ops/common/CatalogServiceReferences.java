package com.lowaltitude.inspection.ops.common;

import java.util.List;
import java.util.Set;
import java.util.UUID;

/** 运营目录删除前，按服务类型和稳定 ID 批量查找外部业务引用。 */
public interface CatalogServiceReferences {
    Set<UUID> referencedServiceIds(String type, List<UUID> ids);
}
