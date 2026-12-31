package com.lowaltitude.inspection.crew;

import com.lowaltitude.inspection.content.application.CircleIdentitySql;

/** 邀请、报价、排期和换人共用的在职、执照和机构资质判定。既有履约不因圈内禁言而中断。 */
public final class CrewEligibility {
    private CrewEligibility() {}

    /** 仅接受服务内固定的列名或绑定占位符，每个参数只引用一次。 */
    public static String eligible(String pilot, String provider) {
        return """
                EXISTS (SELECT 1 FROM (SELECT %s::uuid account_id,'PILOT'::text identity_kind,%s::uuid org_id) crew_actor
                        JOIN identity_user crew_user ON crew_user.id=crew_actor.account_id
                            AND crew_user.default_organization_id=crew_actor.org_id
                        JOIN identity_organization crew_org ON crew_org.id=crew_actor.org_id
                            AND crew_org.qualification_reviewed_at IS NOT NULL
                        JOIN identity_business_identity crew_biz ON crew_biz.organization_id=crew_org.id
                            AND crew_biz.kind='SERVICE_PROVIDER' AND crew_biz.status='ACTIVE'
                        WHERE %s)
                """.formatted(expression(pilot), expression(provider), CircleIdentitySql.certified("crew_actor"));
    }

    private static String expression(String value) {
        if (!value.matches("\\?|:[a-zA-Z_][a-zA-Z_0-9]*|[a-zA-Z_][a-zA-Z_0-9]*(\\.[a-zA-Z_][a-zA-Z_0-9]*)?"))
            throw new IllegalArgumentException("invalid crew column");
        return value;
    }
}
