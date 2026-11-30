package com.lowaltitude.inspection.identity.domain;

/**
 * 手机号注册时给每个个人账号建的“个人客户机构”（机构编码 PERSONAL-xxx，类型 CUSTOMER）。
 * 它只是账号的默认机构，用于归属和权限，不是企业身份：对外的账号资料（IdentityProfile）不把它当作组织，
 * 业务模块据此把这类账号判为“个人”。
 */
public final class PersonalCustomerOrganization {

    public static final String CODE_PREFIX = "PERSONAL-";

    private PersonalCustomerOrganization() {
    }

    public static boolean isPersonal(String organizationCode) {
        return organizationCode != null && organizationCode.startsWith(CODE_PREFIX);
    }
}
