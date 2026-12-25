package com.lowaltitude.inspection.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OnboardingException.Error;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.AccountRoleRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.AccountRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.AttachmentRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.OrganizationRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.QualificationRow;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;

/**
 * 机构入驻与资质审核的规则（S3-1）。mapper 用替身，SQL 文本由 OrganizationOnboardingMapperSqlTest 检查。
 * 示例的统一社会信用代码只符合格式，不对应任何真实主体。
 */
class OrganizationOnboardingServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-22T02:00:00Z");
    private static final OffsetDateTime AT = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final UUID ORG = UUID.fromString("c1000000-0000-4000-8000-000000000099");
    private static final UUID OPERATOR_ID = UUID.fromString("90000000-0000-4000-8000-0000000000b1");
    private static final UUID ACCOUNT = UUID.fromString("c1000000-0000-4000-8000-0000000000c1");
    private static final String LICENSE = "00000000000000000X";
    private static final OrganizationOnboardingService.Operator OPERATOR =
            new OrganizationOnboardingService.Operator(OPERATOR_ID, "平台运营（示例）");

    private final OrganizationOnboardingMapper mapper = mock(OrganizationOnboardingMapper.class);
    private final List<String> hashed = new ArrayList<>();
    private final List<String> stored = new ArrayList<>();
    private boolean storeUp = true;
    private final OnboardingPorts.QualificationFiles files = new OnboardingPorts.QualificationFiles() {
        @Override
        public void put(String key, byte[] content) {
            if (!storeUp) {
                throw new OnboardingPorts.FileStoreUnavailableException("down");
            }
            stored.add(key);
        }

        @Override
        public byte[] read(String key) {
            throw new OnboardingPorts.FileStoreUnavailableException("down");
        }
    };
    /** 巡检模块的服务商资料（S6-01）：机构 ID → 状态；开通的调用按顺序记下。 */
    private final java.util.Map<UUID, OnboardingPorts.ProviderProfileStatus> profiles = new java.util.HashMap<>();
    private final List<UUID> opened = new ArrayList<>();
    private final OnboardingPorts.ProviderProfiles providerProfiles = new OnboardingPorts.ProviderProfiles() {
        @Override
        public OnboardingPorts.ProviderProfileStatus status(UUID organizationId) {
            return profiles.getOrDefault(organizationId, OnboardingPorts.ProviderProfileStatus.NOT_OPENED);
        }

        @Override
        public OnboardingPorts.ProviderProfileStatus open(UUID organizationId) {
            opened.add(organizationId);
            OnboardingPorts.ProviderProfileStatus before = status(organizationId);
            profiles.put(organizationId, OnboardingPorts.ProviderProfileStatus.ACTIVE);
            return before;
        }
    };
    private final OrganizationOnboardingService service = new OrganizationOnboardingService(mapper,
            code -> "370500".equals(code) ? Optional.of("东营市") : Optional.empty(),
            raw -> {
                hashed.add(raw);
                return "bcrypt:" + raw.length();
            },
            files, providerProfiles, Clock.fixed(NOW, ZoneOffset.UTC), new SecureRandom());

    private OrganizationRow organization(String type, String status) {
        return new OrganizationRow(ORG, "ORG-20261122-ABCDEF01", "黄河口教育装备（示例）", type, "370500", "ACTIVE", null, AT,
                0, status, LICENSE, false);
    }

    private void existing(String type, String qualificationStatus) {
        when(mapper.lockOrganization(ORG)).thenReturn(ORG);
        when(mapper.findOrganization(ORG)).thenReturn(organization(type, qualificationStatus));
    }

    private static QualificationRow qualification(String status, int version) {
        return new QualificationRow(ORG, "黄河口教育装备（示例）有限公司", LICENSE, null, null, status, AT,
                "SUBMITTED".equals(status) ? null : AT, "REJECTED".equals(status) ? "照片不清" : null, version, "经办人");
    }

    // ---- 新建 ----

    @Test
    void createsAnOrganizationOncePerKeyAndRecordsIt() {
        UUID key = UUID.randomUUID();
        when(mapper.insertOrganization(anyString(), eq("黄河口教育装备（示例）"), eq("PROVIDER"), eq("370500"), eq(key),
                eq(AT))).thenReturn(ORG);
        when(mapper.findOrganization(ORG)).thenReturn(organization("PROVIDER", "NOT_SUBMITTED"));

        OpsOrganizationCreated created = service.create(key, "provider", " 黄河口教育装备（示例） ", "370500", LICENSE, OPERATOR);

        assertThat(created.created()).isTrue();
        assertThat(created.detail().organization().cityName()).isEqualTo("东营市");
        assertThat(created.detail().grantableRoles()).containsExactly(
                OpsGrantableRole.PROVIDER_OPERATOR, OpsGrantableRole.PROVIDER_ADMIN);
        verify(mapper).insertOperation(ORG, "CREATE", "新建经营机构“黄河口教育装备（示例）”，城市 东营市（370500）", OPERATOR_ID,
                "平台运营（示例）", AT);

        when(mapper.findOrganizationByCreateKey(key)).thenReturn(ORG);
        when(mapper.findInitialType(ORG)).thenReturn("PROVIDER");
        assertThat(service.create(key, "PROVIDER", "黄河口教育装备（示例）", "370500", LICENSE, OPERATOR).created()).isFalse();
        assertRejected(() -> service.create(key, "PROVIDER", "别的名字", "370500", LICENSE, OPERATOR), Error.IDEMPOTENCY_CONFLICT);
        assertRejected(() -> service.create(UUID.randomUUID(), "PROVIDER", "名", "370100", LICENSE, OPERATOR), Error.CITY_UNKNOWN);
        assertInvalid(() -> service.create(UUID.randomUUID(), "PLATFORM", "名", "370500", LICENSE, OPERATOR));
        assertInvalid(() -> service.create(UUID.randomUUID(), "PROVIDER", "长".repeat(61), "370500", LICENSE, OPERATOR));
        assertInvalid(() -> service.create(null, "PROVIDER", "名", "370500", LICENSE, OPERATOR));
    }

    @Test
    void duplicateSubjectCannotBeCreatedOrAssignedToAnotherSubject() {
        when(mapper.hasOtherSubject(LICENSE, null)).thenReturn(true);
        assertRejected(() -> service.create(UUID.randomUUID(), "CUSTOMER", "同一主体", "370500", LICENSE, OPERATOR),
                Error.SUBJECT_EXISTS);
        verify(mapper, never()).insertOrganization(any(), any(), any(), any(), any(), any());
        existing("PROVIDER", "NOT_SUBMITTED");
        when(mapper.hasConflictingSubjectIdentity(ORG, LICENSE)).thenReturn(true);
        assertRejected(() -> service.saveDraft(ORG,
                new OrganizationOnboardingService.QualificationDraft("其他主体", LICENSE, null, null, null), OPERATOR),
                Error.SUBJECT_MISMATCH);
    }

    // ---- 资料与审核 ----

    @Test
    void submittingQualificationPutsItBackToPendingAndWithdrawsTheReview() {
        existing("PROVIDER", "NOT_SUBMITTED");
        var draft = new OrganizationOnboardingService.QualificationDraft("主体", LICENSE, null, null, null);
        service.saveDraft(ORG, new OrganizationOnboardingService.QualificationDraft(null, null, null, null, null), OPERATOR);
        verify(mapper, never()).updateQualificationReviewedAt(any(), any(), any());
        assertRejected(() -> service.submitQualification(ORG, draft, OPERATOR), Error.QUALIFICATION_INCOMPLETE);
        when(mapper.findAttachments(ORG)).thenReturn(List.of(attachment()));
        service.submitQualification(ORG, draft, OPERATOR);
        verify(mapper).writeQualification(ORG, "主体", LICENSE, null, null, "SUBMITTED", OPERATOR_ID, AT);
        verify(mapper).updateQualificationReviewedAt(ORG, null, AT);
        when(mapper.findQualification(ORG)).thenReturn(qualification("SUBMITTED", 2));
        assertRejected(() -> service.saveDraft(ORG, draft, OPERATOR), Error.QUALIFICATION_LOCKED);
        assertRejected(() -> service.removeAttachment(ORG, UUID.randomUUID(), OPERATOR), Error.QUALIFICATION_LOCKED);
        when(mapper.submittedBy(ORG, OPERATOR_ID)).thenReturn(true);
        assertThat(service.qualificationReviewPage(ORG, OPERATOR).canReview()).isFalse();
        assertRejected(() -> service.review(ORG, "APPROVE", null, 2, OPERATOR), Error.QUALIFICATION_SELF_REVIEW);
        assertRejected(() -> service.review(ORG, "REJECT", "请补正", 2, OPERATOR), Error.QUALIFICATION_SELF_REVIEW);
        when(mapper.findQualification(ORG)).thenReturn(qualification("NOT_SUBMITTED", 2));
        assertThat(service.qualificationReviewPage(ORG, OPERATOR).canReview()).isFalse();
        assertRejected(() -> service.submitQualification(ORG, draft, OPERATOR), Error.VERSION_CONFLICT);
        // 统一社会信用代码只认 18 位数字和大写字母（不含 I、O、Z、S、V）。
        for (String bad : List.of("12345", "0000000000000000O0", "00000000000000000Z", "0000000000000000000")) {
            assertInvalid(() -> service.submitQualification(ORG, new OrganizationOnboardingService.QualificationDraft(
                    "主体", bad, null, null, 2), OPERATOR));
        }
    }

    @Test
    void approvingNeedsAnAttachmentAndWritesTheReviewTime() {
        existing("PROVIDER", "SUBMITTED");
        when(mapper.findQualification(ORG)).thenReturn(qualification("SUBMITTED", 3));
        when(mapper.findAttachments(ORG)).thenReturn(List.of());

        assertThat(service.qualificationReviewPage(ORG, OPERATOR).canReview()).isTrue();
        assertRejected(() -> service.review(ORG, "APPROVE", null, 3, OPERATOR), Error.QUALIFICATION_INCOMPLETE);
        assertRejected(() -> service.review(ORG, "APPROVE", null, 2, OPERATOR), Error.VERSION_CONFLICT);

        when(mapper.findAttachments(ORG)).thenReturn(List.of(attachment()));
        when(mapper.reviewQualification(ORG, "APPROVED", null, OPERATOR_ID, 3, AT)).thenReturn(1);
        OpsOrganizationDetailView detail = service.review(ORG, "approve", "营业执照与行业资质已核对", 3, OPERATOR);

        assertThat(detail.providerProfileStatus()).isEqualTo(OnboardingPorts.ProviderProfileStatus.NOT_OPENED);
        assertThat(opened).isEmpty();
        verify(mapper).updateQualificationReviewedAt(ORG, AT, AT);
        verify(mapper).insertOperation(ORG, "QUALIFICATION_APPROVE", "资质审核通过：营业执照与行业资质已核对", OPERATOR_ID,
                "平台运营（示例）", AT);
    }

    @Test
    void rejectingNeedsAReasonAndClearsTheReviewTime() {
        existing("PROVIDER", "SUBMITTED");
        when(mapper.findQualification(ORG)).thenReturn(qualification("SUBMITTED", 0));

        assertInvalid(() -> service.review(ORG, "REJECT", " ", 0, OPERATOR));
        assertInvalid(() -> service.review(ORG, "PASS", null, 0, OPERATOR));
        assertInvalid(() -> service.review(ORG, "REJECT", "原因", null, OPERATOR));

        when(mapper.reviewQualification(ORG, "REJECTED", "营业执照照片不清", OPERATOR_ID, 0, AT)).thenReturn(1);
        service.review(ORG, "REJECT", "营业执照照片不清", 0, OPERATOR);
        verify(mapper).updateQualificationReviewedAt(ORG, null, AT);
        verify(mapper).insertOperation(ORG, "QUALIFICATION_REJECT", "资质审核驳回：营业执照照片不清", OPERATOR_ID,
                "平台运营（示例）", AT);

        when(mapper.findQualification(ORG)).thenReturn(qualification("REJECTED", 1));
        assertRejected(() -> service.review(ORG, "APPROVE", null, 1, OPERATOR), Error.QUALIFICATION_NOT_PENDING);
        when(mapper.findQualification(ORG)).thenReturn(null);
        assertRejected(() -> service.review(ORG, "APPROVE", null, 0, OPERATOR), Error.QUALIFICATION_NOT_PENDING);
    }

    // ---- 服务商资料（S6-01） ----

    @Test
    void selfApplicationCannotBeSelfApprovedButOperatorMayFinishAssistedRegistration() {
        reviewed();
        when(mapper.businesses(ORG)).thenReturn(List.of(new OrganizationOnboardingMapper.BusinessRow(
                "MERCHANT", "PENDING", 1, null, OPERATOR_ID, "APPLY")));
        assertRejected(() -> service.reviewBusiness(ORG, "MERCHANT", "APPROVE", 1, null, OPERATOR),
                Error.QUALIFICATION_SELF_REVIEW);
        when(mapper.assistedAtCreation(ORG, "MERCHANT", OPERATOR_ID)).thenReturn(true);
        service.reviewBusiness(ORG, "MERCHANT", "APPROVE", 1, null, OPERATOR);
        verify(mapper).writeBusiness(ORG, "MERCHANT", "ACTIVE", null, false, OPERATOR_ID, "APPROVE", AT);
    }

    @Test
    void merchantApprovalDoesNotCreateAServiceProvider() {
        reviewed();
        when(mapper.businesses(ORG)).thenReturn(List.of(new OrganizationOnboardingMapper.BusinessRow(
                "MERCHANT", "PENDING", 1, null, null, null)));
        service.reviewBusiness(ORG, "MERCHANT", "APPROVE", 1, null, OPERATOR);
        assertThat(opened).isEmpty();
        assertRejected(() -> service.reviewBusiness(ORG, "MERCHANT", "APPROVE", 3, null, OPERATOR),
                Error.VERSION_CONFLICT);
        assertThatThrownBy(() -> service.reviewBusiness(ORG, "MERCHANT", "REJECT", 1, " ", OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void openingTheProviderProfileNeedsAReviewedQualificationAndIsIdempotent() {
        when(mapper.businesses(ORG)).thenReturn(List.of(new OrganizationOnboardingMapper.BusinessRow(
                "SERVICE_PROVIDER", "ACTIVE", 1, null, null, null)));
        existing("PROVIDER", "SUBMITTED");
        assertThat(service.organization(ORG).providerProfileStatus())
                .isEqualTo(OnboardingPorts.ProviderProfileStatus.NOT_OPENED);

        // 资质还没审核通过（机构上没有审核通过时间）：不开通。
        assertRejected(() -> service.openProviderProfile(ORG, OPERATOR), Error.QUALIFICATION_NOT_APPROVED);
        assertThat(opened).isEmpty();

        reviewed();
        OpsOrganizationDetailView detail = service.openProviderProfile(ORG, OPERATOR);

        assertThat(detail.providerProfileStatus()).isEqualTo(OnboardingPorts.ProviderProfileStatus.ACTIVE);
        assertThat(opened).containsExactly(ORG);
        verify(mapper).insertOperation(eq(ORG), eq("PROVIDER_PROFILE_OPEN"), org.mockito.ArgumentMatchers.startsWith(
                "开通服务商资料"), eq(OPERATOR_ID), eq("平台运营（示例）"), eq(AT));

        // 再开一次：直接返回，不再调巡检、不再记操作记录；资质之后被改回待审核也一样（已开通的不收回）。
        existing("PROVIDER", "SUBMITTED");
        assertThat(service.openProviderProfile(ORG, OPERATOR).providerProfileStatus())
                .isEqualTo(OnboardingPorts.ProviderProfileStatus.ACTIVE);
        assertThat(opened).containsExactly(ORG);
        verify(mapper).insertOperation(eq(ORG), eq("PROVIDER_PROFILE_OPEN"), anyString(), any(), anyString(), any());
    }

    @Test
    void aDisabledProviderProfileIsReopenedAndRecorded() {
        when(mapper.businesses(ORG)).thenReturn(List.of(new OrganizationOnboardingMapper.BusinessRow(
                "SERVICE_PROVIDER", "ACTIVE", 1, null, null, null)));
        reviewed();
        profiles.put(ORG, OnboardingPorts.ProviderProfileStatus.DISABLED);

        assertThat(service.openProviderProfile(ORG, OPERATOR).providerProfileStatus())
                .isEqualTo(OnboardingPorts.ProviderProfileStatus.ACTIVE);
        verify(mapper).insertOperation(eq(ORG), eq("PROVIDER_PROFILE_OPEN"), org.mockito.ArgumentMatchers.startsWith(
                "恢复服务商资料"), eq(OPERATOR_ID), anyString(), eq(AT));
    }

    @Test
    void onlyActiveProviderOrganizationsCanOpenAProviderProfile() {
        when(mapper.lockOrganization(ORG)).thenReturn(ORG);
        when(mapper.findOrganization(ORG)).thenReturn(new OrganizationRow(ORG, "ORG-20261122-ABCDEF01", "企业客户（示例）",
                "CUSTOMER", "370500", "ACTIVE", AT, AT, 0, "APPROVED", LICENSE, false));
        assertRejected(() -> service.openProviderProfile(ORG, OPERATOR), Error.PROVIDER_PROFILE_NOT_APPLICABLE);
        // 企业客户的详情里没有服务商资料这一项。
        assertThat(service.organization(ORG).providerProfileStatus()).isNull();

        when(mapper.findOrganization(ORG)).thenReturn(new OrganizationRow(ORG, "ORG-20261122-ABCDEF01", "停用机构（示例）",
                "PROVIDER", "370500", "DISABLED", AT, AT, 0, "APPROVED", LICENSE, false));
        assertRejected(() -> service.openProviderProfile(ORG, OPERATOR), Error.PROVIDER_PROFILE_NOT_APPLICABLE);

        when(mapper.lockOrganization(ORG)).thenReturn(null);
        assertRejected(() -> service.openProviderProfile(ORG, OPERATOR), Error.NOT_FOUND);
        assertRejected(() -> service.openProviderProfile(null, OPERATOR), Error.NOT_FOUND);
        assertInvalid(() -> service.openProviderProfile(ORG, null));
        assertThat(opened).isEmpty();
        verify(mapper, never()).insertOperation(any(), eq("PROVIDER_PROFILE_OPEN"), anyString(), any(), anyString(),
                any());
    }

    /** 代码里的每个操作记录动作都在数据库的 CHECK 约束里（迁移 V022）。 */
    @Test
    void everyOperationActionIsAllowedByTheLatestMigration() throws Exception {
        String migration;
        try (var stream = getClass().getResourceAsStream(
                "/db/migration/identity/V023__provider_admin_and_staff.sql")) {
            assertThat(stream).isNotNull();
            migration = new String(stream.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        }
        for (OpsOrganizationAction action : OpsOrganizationAction.values()) {
            assertThat(migration).contains("'" + action.name() + "'");
        }
    }

    /** 资质审核通过的在用经营机构（机构上有审核通过时间）。 */
    private void reviewed() {
        when(mapper.lockOrganization(ORG)).thenReturn(ORG);
        when(mapper.findOrganization(ORG)).thenReturn(new OrganizationRow(ORG, "ORG-20261122-ABCDEF01",
                "黄河口教育装备（示例）", "PROVIDER", "370500", "ACTIVE", AT, AT, 0, "APPROVED", LICENSE, false));
    }

    // ---- 附件 ----

    @Test
    void attachmentsAreSniffedLimitedAndReopenTheReview() {
        existing("PROVIDER", "APPROVED");
        when(mapper.findAttachments(ORG)).thenReturn(List.of());

        byte[] pdf = "%PDF-1.7 示例".getBytes(java.nio.charset.StandardCharsets.UTF_8);

        service.addAttachment(ORG, "C:\\\\资料\\\\营业执照.pdf", pdf, OPERATOR);

        assertThat(stored).singleElement().asString().startsWith("organizations/" + ORG + "/qualification/");
        verify(mapper).insertAttachment(any(), eq(ORG), eq("营业执照.pdf"), eq("application/pdf"), eq((long) pdf.length),
                anyString(), eq(stored.getFirst()), eq("SUPPORTING"), eq(OPERATOR_ID), eq(AT));
        // 草稿中的附件操作不会撤下已生效的资质。
        verify(mapper, never()).updateQualificationReviewedAt(any(), any(), any());

        assertThat(OrganizationOnboardingService.sniff(new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0}))
                .isEqualTo("image/jpeg");
        assertThat(OrganizationOnboardingService.sniff(new byte[] {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}))
                .isEqualTo("image/png");
        assertInvalid(() -> service.addAttachment(ORG, "a.exe", new byte[] {'M', 'Z', 0, 0}, OPERATOR));
        assertInvalid(() -> service.addAttachment(ORG, "a.pdf", new byte[0], OPERATOR));
        assertInvalid(() -> service.addAttachment(ORG, "  ", pdf, OPERATOR));

        storeUp = false;
        assertRejected(() -> service.addAttachment(ORG, "b.pdf", pdf, OPERATOR), Error.FILE_STORE_UNAVAILABLE);
        storeUp = true;
        List<AttachmentRow> full = new ArrayList<>();
        for (int i = 0; i < OrganizationOnboardingService.MAX_ATTACHMENTS; i++) {
            full.add(attachment());
        }
        when(mapper.findAttachments(ORG)).thenReturn(full);
        assertRejected(() -> service.addAttachment(ORG, "c.pdf", pdf, OPERATOR), Error.ATTACHMENT_LIMIT);
        when(mapper.findAttachment(eq(ORG), any())).thenReturn(null);
        assertRejected(() -> service.removeAttachment(ORG, UUID.randomUUID(), OPERATOR), Error.NOT_FOUND);
    }

    // ---- 账号与角色 ----

    @Test
    void createsAnAccountWithAOneTimePasswordAndOnlyGrantableRoles() {
        existing("PROVIDER", "APPROVED");
        when(mapper.insertAccount(eq("hhk-ops"), eq("黄河口操作员"), anyString(), eq(ORG), eq(AT))).thenReturn(ACCOUNT);
        when(mapper.findAccounts(ORG)).thenReturn(List.of(new AccountRow(ACCOUNT, "hhk-ops", "黄河口操作员", "ACTIVE", AT)));
        when(mapper.findAccountRoles(eq(ORG), eq(List.of(ACCOUNT)))).thenReturn(List.of(
                new AccountRoleRow(ACCOUNT, "PROVIDER_OPERATOR")));

        OpsAccountCreatedView created = service.createAccount(ORG, "hhk-ops", "黄河口操作员",
                List.of("provider_operator"), OPERATOR);

        assertThat(created.initialPassword()).hasSize(12).matches("[A-HJ-NP-Za-km-np-z2-9]{12}")
                .containsPattern("[A-Z]").containsPattern("[a-z]").containsPattern("[0-9]");
        assertThat(hashed).containsExactly(created.initialPassword());
        assertThat(created.account().roles()).containsExactly("PROVIDER_OPERATOR");
        verify(mapper).insertMember(ORG, ACCOUNT, AT);
        verify(mapper).grantRole(ACCOUNT, "PROVIDER_OPERATOR", ORG);
        verify(mapper).insertOperation(eq(ORG), eq("ACCOUNT_CREATE"), eq("新建账号 hhk-ops（黄河口操作员），角色：机构操作员"),
                eq(OPERATOR_ID), anyString(), eq(AT));

        // 经营机构不能授客户角色；平台角色谁都不能授；直播主办随直播删除（2026-12-15）不能再授；登录名格式和占用。
        assertRejected(() -> service.createAccount(ORG, "hhk-two", "二号", List.of("LIVE_HOST"), OPERATOR),
                Error.ROLE_NOT_GRANTABLE);
        assertRejected(() -> service.createAccount(ORG, "hhk-two", "二号", List.of("CUSTOMER"), OPERATOR),
                Error.ROLE_NOT_GRANTABLE);
        assertRejected(() -> service.createAccount(ORG, "hhk-two", "二号", List.of("PLATFORM_OPERATOR"), OPERATOR),
                Error.ROLE_NOT_GRANTABLE);
        assertInvalid(() -> service.createAccount(ORG, "Ab", "二号", List.of("PROVIDER_OPERATOR"), OPERATOR));
        assertInvalid(() -> service.createAccount(ORG, "hhk-two", "二号", List.of(), OPERATOR));
        when(mapper.insertAccount(eq("hhk-taken"), anyString(), anyString(), eq(ORG), eq(AT))).thenReturn(null);
        assertRejected(() -> service.createAccount(ORG, "hhk-taken", "三号", List.of("PROVIDER_OPERATOR"), OPERATOR),
                Error.LOGIN_NAME_TAKEN);
    }

    @Test
    void customerAccountsGetTheGlobalCustomerRole() {
        existing("CUSTOMER", "NOT_SUBMITTED");
        when(mapper.insertAccount(eq("corp-buyer"), anyString(), anyString(), eq(ORG), eq(AT))).thenReturn(ACCOUNT);
        when(mapper.findAccounts(ORG)).thenReturn(List.of(new AccountRow(ACCOUNT, "corp-buyer", "采购", "ACTIVE", AT)));

        service.createAccount(ORG, "corp-buyer", "采购", List.of("CUSTOMER"), OPERATOR);

        verify(mapper).grantRole(eq(ACCOUNT), eq("CUSTOMER"), isNull());
    }

    @Test
    void replacingRolesChangesOnlyTheDifferenceAndInvalidatesOldTokens() {
        existing("PROVIDER", "APPROVED");
        when(mapper.lockAccount(ORG, ACCOUNT)).thenReturn(new AccountRow(ACCOUNT, "hhk-ops", "黄河口操作员", "ACTIVE", AT));
        when(mapper.findAccountRoles(eq(ORG), eq(List.of(ACCOUNT))))
                .thenReturn(List.of(new AccountRoleRow(ACCOUNT, "PROVIDER_OPERATOR")));
        when(mapper.revokeRole(ACCOUNT, "PROVIDER_OPERATOR", ORG)).thenReturn(1);

        service.replaceRoles(ORG, ACCOUNT, List.of(), OPERATOR);

        verify(mapper, never()).grantRole(any(), any(), any());
        verify(mapper).revokeRole(ACCOUNT, "PROVIDER_OPERATOR", ORG);
        verify(mapper).bumpTokenVersion(ACCOUNT, AT);
        verify(mapper).insertOperation(ORG, "ROLES_CHANGE", "账号 hhk-ops：收回 机构操作员（需重新登录）",
                OPERATOR_ID, "平台运营（示例）", AT);

        when(mapper.findAccountRoles(eq(ORG), eq(List.of(ACCOUNT)))).thenReturn(List.of());
        when(mapper.grantRole(ACCOUNT, "PROVIDER_OPERATOR", ORG)).thenReturn(1);
        service.replaceRoles(ORG, ACCOUNT, List.of("PROVIDER_OPERATOR"), OPERATOR);
        verify(mapper).insertOperation(ORG, "ROLES_CHANGE", "账号 hhk-ops：授予 机构操作员（需重新登录）",
                OPERATOR_ID, "平台运营（示例）", AT);
    }

    @Test
    void revocationMustTakeEffectBeforeTheOperatorSeesSuccess() {
        existing("PROVIDER", "APPROVED");
        when(mapper.lockAccount(ORG, ACCOUNT)).thenReturn(new AccountRow(ACCOUNT, "hhk-ops", "操作员", "ACTIVE", AT));
        when(mapper.findAccountRoles(ORG, List.of(ACCOUNT))).thenReturn(List.of(new AccountRoleRow(ACCOUNT, "PROVIDER_OPERATOR")));
        when(mapper.revokeRole(ACCOUNT, "PROVIDER_OPERATOR", ORG)).thenReturn(0);

        assertRejected(() -> service.replaceRoles(ORG, ACCOUNT, List.of(), OPERATOR), Error.VERSION_CONFLICT);
        verify(mapper, never()).bumpTokenVersion(any(), any());
    }

    @Test
    void legacyAccountRoleEditorCannotDisableAnActiveProcurementMembership() {
        existing("CUSTOMER", "APPROVED");
        when(mapper.lockAccount(ORG, ACCOUNT)).thenReturn(new AccountRow(ACCOUNT, "corp-buyer", "采购", "ACTIVE", AT));
        when(mapper.findAccountRoles(ORG, List.of(ACCOUNT))).thenReturn(List.of(new AccountRoleRow(ACCOUNT, "CUSTOMER")));
        when(mapper.hasProcurementMembership(ACCOUNT)).thenReturn(true);
        assertRejected(() -> service.replaceRoles(ORG, ACCOUNT, List.of(), OPERATOR), Error.CUSTOMER_ROLE_IN_USE);
        verify(mapper, never()).revokeRole(any(), any(), any());
        verify(mapper, never()).bumpTokenVersion(any(), any());
    }

    @Test
    void replacingWithTheSameRolesChangesNothing() {
        existing("PROVIDER", "APPROVED");
        when(mapper.lockAccount(ORG, ACCOUNT)).thenReturn(new AccountRow(ACCOUNT, "hhk-ops", "黄河口操作员", "ACTIVE", AT));
        when(mapper.findAccountRoles(eq(ORG), eq(List.of(ACCOUNT))))
                .thenReturn(List.of(new AccountRoleRow(ACCOUNT, "PROVIDER_OPERATOR")));

        service.replaceRoles(ORG, ACCOUNT, List.of("PROVIDER_OPERATOR"), OPERATOR);

        verify(mapper, never()).bumpTokenVersion(any(), any());
        verify(mapper, never()).insertOperation(any(), anyString(), anyString(), any(), anyString(), any());
        when(mapper.lockAccount(ORG, ACCOUNT)).thenReturn(null);
        assertRejected(() -> service.replaceRoles(ORG, ACCOUNT, List.of(), OPERATOR), Error.NOT_FOUND);
    }

    @Test
    void platformOrUnknownOrganizationsAreNotFound() {
        when(mapper.lockOrganization(ORG)).thenReturn(null);
        when(mapper.findOrganization(ORG)).thenReturn(null);

        assertRejected(() -> service.organization(ORG), Error.NOT_FOUND);
        assertRejected(() -> service.review(ORG, "APPROVE", null, 0, OPERATOR), Error.NOT_FOUND);
        assertInvalid(() -> service.organizations(null, null, "WAITING", 1, 20));
        assertInvalid(() -> service.organizations(null, "PLATFORM", null, 1, 20));
        assertInvalid(() -> service.organizations(null, null, null, 1, 51));
        when(mapper.countOrganizations(null, null, "SUBMITTED")).thenReturn(0L);
        assertThat(service.organizations(" % ", null, "submitted", 1, 20).items()).isEmpty();
        verify(mapper).findOrganizations(isNull(), isNull(), eq("SUBMITTED"), eq(20), anyInt());
    }

    private static AttachmentRow attachment() {
        return new AttachmentRow(UUID.randomUUID(), ORG, "营业执照.pdf", "application/pdf", 10, "0".repeat(64),
                "organizations/" + ORG + "/qualification/" + UUID.randomUUID(), AT, "BUSINESS_LICENSE");
    }

    private static void assertRejected(ThrowingCallable call, Error error) {
        assertThatThrownBy(call).isInstanceOfSatisfying(OnboardingException.class,
                exception -> assertThat(exception.error()).isEqualTo(error));
    }

    private static void assertInvalid(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOf(IllegalArgumentException.class);
    }
}
