package com.lowaltitude.inspection.content.application;

/** 由运营、圈内读取、媒体鉴权共同使用。角色变动与执照到期无需重写圈内历史数据。 */
public final class CircleIdentitySql {
    private CircleIdentitySql() {}

    /** 只接受服务内的 SQL 别名。列表、头像和帖子必须使用同一个在职判定。 */
    public static String visible(String alias) {
        return eligible(alias, false);
    }

    public static String certified(String alias) {
        return eligible(alias, true);
    }

    private static String eligible(String alias, boolean certificate) {
        if (!alias.matches("[A-Za-z_][A-Za-z0-9_]*")) throw new IllegalArgumentException("invalid profile alias");
        String pilot = """
                (%1$s.identity_kind='PILOT' AND cr.role_code='PROVIDER_PILOT' AND cr.scope_type='ORGANIZATION' AND cur.organization_id=cu.default_organization_id
                 AND EXISTS (SELECT 1 FROM identity_provider_pilot cp
                             JOIN identity_organization co ON co.id=cp.organization_id
                             JOIN identity_organization_member cm ON cm.organization_id=co.id AND cm.user_id=cp.user_id
                            WHERE cp.user_id=cu.id AND cp.organization_id=cur.organization_id AND cp.removed_at IS NULL
                              AND co.organization_type='PROVIDER' AND co.status='ACTIVE' AND NOT co.listing_suspended
                              AND cm.member_status='ACTIVE' AND cm.removed_at IS NULL %2$s)
                 AND EXISTS (SELECT 1 FROM identity_role_permission crp JOIN identity_permission cpr ON cpr.id=crp.permission_id
                            WHERE crp.role_id=cr.id AND cpr.permission_code='inspection.pilot.work'))
                """.formatted(alias, certificate
                ? "AND cp.license_valid_until >= (statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date" : "");
        String customer = "(%s.identity_kind='CUSTOMER' AND cr.role_code='CUSTOMER' AND cr.scope_type='GLOBAL' AND cur.organization_id IS NULL)"
                .formatted(alias);
        return """
                EXISTS (SELECT 1 FROM identity_user cu
                        JOIN identity_user_role cur ON cur.user_id=cu.id
                        JOIN identity_role cr ON cr.id=cur.role_id
                        WHERE cu.id=%s.account_id AND cu.status='ACTIVE' AND cr.status='ACTIVE'
                          AND cur.valid_from<=statement_timestamp()
                          AND (cur.valid_until IS NULL OR cur.valid_until>statement_timestamp())
                          AND (%s))
                """.formatted(alias, certificate ? pilot : customer + " OR " + pilot);
    }
}
