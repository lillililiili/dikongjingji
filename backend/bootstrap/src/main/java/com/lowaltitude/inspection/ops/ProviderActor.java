package com.lowaltitude.inspection.ops;

import java.util.Objects;
import java.util.UUID;

/**
 * 机构工作台（/api/v1/provider/…）当前操作员：带账号 ID、所属经营机构 ID 和显示名（写入操作留痕）。
 */
public record ProviderActor(UUID accountId, UUID organizationId, String displayName) {

    public ProviderActor {
        Objects.requireNonNull(accountId, "accountId");
        Objects.requireNonNull(organizationId, "organizationId");
        Objects.requireNonNull(displayName, "displayName");
    }

    public OpsActor asOpsActor() {
        return new OpsActor(accountId, displayName);
    }
}
