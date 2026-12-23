package com.lowaltitude.inspection.identity.domain;

import java.time.LocalDate;
import java.util.UUID;

/** 各模块按机构汇总的首条有效业务记录，用于跨服务目录去重，不向工作台返回机构 ID。 */
public record OpsOrganizationEntry(UUID organizationId, LocalDate entryDate) {
}
