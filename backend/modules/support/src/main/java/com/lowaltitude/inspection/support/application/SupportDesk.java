package com.lowaltitude.inspection.support.application;

import java.util.UUID;

/**
 * 平台客服身份区分接待人和主管，机构工作台按机构范围处理商家或服务商会话。
 * 二者只能是其一。
 */
public record SupportDesk(boolean platform, UUID organizationId, UUID operatorId, boolean supervisor) {

    public SupportDesk {
        if (platform == (organizationId != null) || platform != (operatorId != null) || (!platform && supervisor)) {
            throw new IllegalArgumentException("a desk is the platform or one organization");
        }
    }

    public static SupportDesk platformSupport(UUID operatorId, boolean supervisor) {
        return new SupportDesk(true, null, java.util.Objects.requireNonNull(operatorId), supervisor);
    }

    public static SupportDesk organization(UUID organizationId) {
        if (organizationId == null) {
            throw new IllegalArgumentException("organization is required");
        }
        return new SupportDesk(false, organizationId, null, false);
    }
}
