package com.lowaltitude.inspection.support.infrastructure.persistence;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

public interface AgreementMapper {
    @Select("""
            SELECT d.title, d.version, d.effective_on AS published_on, s.title AS section_title, s.body
            FROM platform_current_agreement d JOIN platform_agreement_section s ON s.agreement_id = d.id
            WHERE d.doc = #{doc}
            ORDER BY s.position
            """)
    List<SectionRow> published(@Param("doc") String doc);

    String CURRENT_PAIR = """
            WITH pair AS (
                SELECT u.id AS user_id, p.id AS privacy_id, u.version AS user_agreement_version,
                       p.version AS privacy_policy_version
                FROM platform_current_agreement u
                JOIN platform_current_agreement p ON p.doc = 'PRIVACY_POLICY'
                WHERE u.doc = 'USER_AGREEMENT'
            )
            """;

    @Select(CURRENT_PAIR + """
            SELECT pair.user_agreement_version, pair.privacy_policy_version, a.accepted_at,
                   child.version AS child_privacy_rules_version, c.accepted_at AS child_privacy_accepted_at
            FROM pair LEFT JOIN account_agreement_acceptance a
                ON a.account_id = #{accountId} AND a.user_agreement_id = pair.user_id
                AND a.privacy_policy_id = pair.privacy_id
            LEFT JOIN platform_current_agreement child ON child.doc = 'CHILD_PRIVACY_RULES'
            LEFT JOIN account_child_privacy_acceptance c
                ON c.account_id = #{accountId} AND c.agreement_id = child.id
            """)
    Consent currentConsent(@Param("accountId") UUID accountId);

    @Insert(CURRENT_PAIR + """
            INSERT INTO account_agreement_acceptance(account_id, user_agreement_id, privacy_policy_id)
            SELECT #{accountId}, user_id, privacy_id FROM pair
            WHERE user_agreement_version = #{userVersion} AND privacy_policy_version = #{privacyVersion}
            ON CONFLICT DO NOTHING
            """)
    void accept(@Param("accountId") UUID accountId, @Param("userVersion") String userVersion,
                @Param("privacyVersion") String privacyVersion);

    @Insert("""
            INSERT INTO account_child_privacy_acceptance(account_id, agreement_id)
            SELECT #{accountId}, id FROM platform_current_agreement
             WHERE doc = 'CHILD_PRIVACY_RULES' AND version = #{version}
            ON CONFLICT DO NOTHING
            """)
    void acceptChildPrivacy(@Param("accountId") UUID accountId, @Param("version") String version);

    record Consent(String userAgreementVersion, String privacyPolicyVersion, Instant acceptedAt,
                   String childPrivacyRulesVersion, Instant childPrivacyAcceptedAt) {}
    record SectionRow(String title, String version, LocalDate publishedOn, String sectionTitle, String body) {}
}
