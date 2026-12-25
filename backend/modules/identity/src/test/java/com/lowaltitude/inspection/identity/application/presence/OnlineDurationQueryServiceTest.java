package com.lowaltitude.inspection.identity.application.presence;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import com.lowaltitude.inspection.identity.application.presence.OnlineDurationQueryService.ParsedOrgQuery;
import com.lowaltitude.inspection.identity.application.presence.OnlineDurationQueryService.ParsedQuery;
import org.junit.jupiter.api.Test;

class OnlineDurationQueryServiceTest {

    @Test
    void parsedQueryPreservesUnderscoreAndPercentWildcardsViaSqlEscape() {
        ParsedQuery underscored = ParsedQuery.parse("e2e_buyer_634156");
        assertThat(underscored.phone()).isNull();
        assertThat(underscored.exactUserId()).isNull();
        assertThat(underscored.rawKeyword()).isEqualTo("e2e_buyer_634156");
        assertThat(underscored.keywordLike()).isEqualTo("%e2e\\_buyer\\_634156%");

        ParsedQuery special = ParsedQuery.parse(" 100%_test\\a ");
        assertThat(special.rawKeyword()).isEqualTo("100%_test\\a");
        assertThat(special.keywordLike()).isEqualTo("%100\\%\\_test\\\\a%");
    }

    @Test
    void parsedQueryRecognizesPhoneUuidAndShortIdHash() {
        ParsedQuery phone = ParsedQuery.parse("13800138000");
        assertThat(phone.phone()).isEqualTo("13800138000");
        assertThat(phone.keywordLike()).isNull();

        UUID uid = UUID.fromString("4081bcfe-c26b-427c-a707-accdeefe395c");
        ParsedQuery byUuid = ParsedQuery.parse(uid.toString());
        assertThat(byUuid.exactUserId()).isEqualTo(uid);
        assertThat(byUuid.keywordLike()).isNull();

        ParsedQuery shortId = ParsedQuery.parse("#e395");
        assertThat(shortId.rawKeyword()).isEqualTo("e395");
        assertThat(shortId.keywordLike()).isEqualTo("%e395%");
    }

    @Test
    void parsedOrgQueryKeepsNumericKeywordsInsteadOfDroppingFilter() {
        ParsedOrgQuery phoneLikeOrg = ParsedOrgQuery.parse("13800138000");
        assertThat(phoneLikeOrg.exactOrgId()).isNull();
        assertThat(phoneLikeOrg.rawKeyword()).isEqualTo("13800138000");
        assertThat(phoneLikeOrg.keywordLike()).isEqualTo("%13800138000%");

        UUID orgId = UUID.fromString("9bea5420-e513-437a-b5fc-a051d612a98f");
        ParsedOrgQuery byUuid = ParsedOrgQuery.parse(orgId.toString());
        assertThat(byUuid.exactOrgId()).isEqualTo(orgId);
        assertThat(byUuid.keywordLike()).isNull();
    }
}
