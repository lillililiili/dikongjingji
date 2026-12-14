package com.lowaltitude.inspection.support.infrastructure.persistence;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

public interface AgreementMapper {
    String EFFECTIVE_DOCUMENT = """
            published_on <= (now() AT TIME ZONE 'Asia/Shanghai')::date
            AND EXISTS (SELECT 1 FROM platform_agreement_section WHERE agreement_id = platform_agreement.id)
            """;

    @Select("""
            WITH current_document AS (
                SELECT id, title, version, published_on FROM platform_agreement
                WHERE doc = #{doc} AND (
                """ + EFFECTIVE_DOCUMENT + """
                )
                ORDER BY published_on DESC LIMIT 1
            )
            SELECT d.title, d.version, d.published_on, s.title AS section_title, s.body
            FROM current_document d JOIN platform_agreement_section s ON s.agreement_id = d.id
            ORDER BY s.position
            """)
    List<SectionRow> published(@Param("doc") String doc);

    String CURRENT_PAIR = """
            WITH active AS (
                SELECT DISTINCT ON (doc) id, doc, version FROM platform_agreement
                WHERE doc IN ('USER_AGREEMENT', 'PRIVACY_POLICY') AND (
                """ + EFFECTIVE_DOCUMENT + """
                ) ORDER BY doc, published_on DESC
            ), pair AS (
                SELECT u.id AS user_id, p.id AS privacy_id, u.version AS user_agreement_version,
                       p.version AS privacy_policy_version
                FROM active u CROSS JOIN active p
                WHERE u.doc = 'USER_AGREEMENT' AND p.doc = 'PRIVACY_POLICY'
            )
            """;

    @Select(CURRENT_PAIR + """
            SELECT pair.user_agreement_version, pair.privacy_policy_version, a.accepted_at
            FROM pair LEFT JOIN account_agreement_acceptance a
                ON a.account_id = #{accountId} AND a.user_agreement_id = pair.user_id
                AND a.privacy_policy_id = pair.privacy_id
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

    record Consent(String userAgreementVersion, String privacyPolicyVersion, Instant acceptedAt) {}
    record SectionRow(String title, String version, LocalDate publishedOn, String sectionTitle, String body) {}
}
