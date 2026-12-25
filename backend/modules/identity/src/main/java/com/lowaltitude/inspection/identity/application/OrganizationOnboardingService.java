package com.lowaltitude.inspection.identity.application;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.lowaltitude.inspection.identity.application.OnboardingException.Error;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.AccountRoleRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.AccountRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.AttachmentRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.OrganizationRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper.QualificationRow;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 运营端“机构入驻与资质审核”（S3-1，契约 contracts/openapi-ops-organization.yaml 1.0.0，迁移 V007）。
 *
 * <ul>
 *   <li>平台运营新建机构（经营机构或企业客户，带所在城市），同一个幂等键只建一家。</li>
 *   <li>资质资料只存文字（主体名称、统一社会信用代码、经营范围、行业资质说明）和附件元数据；草稿允许缺项，正式提交须有营业执照，
 *       上一次的审核结果作废，App 上的“资质已审核”先撤下。</li>
 *   <li>上架（V013）：经营机构新建后、资料待审核或被驳回时 listing_suspended 为 true，商品和服务不能上架，已上架的在 App
 *       不可见；审核通过时为 false。没有资质记录的旧机构不受影响。</li>
 *   <li>审核：经办人回避，只能审冻结的待审版本（带版本号）；通过要有营业执照，写 identity_organization.qualification_reviewed_at；
 *       驳回要写原因，并清空审核时间。</li>
 *   <li>账号：给机构建账号（默认机构就是这家），服务端生成一次性的初始口令，只返回这一次；授机构角色（按机构类型限定），
 *       角色变了令牌版本加一，旧令牌立刻失效。</li>
 *   <li>开通服务商资料（S6-01，契约 1.1.0）：资质审核通过的在用经营机构，经端口在巡检模块建服务商资料；幂等。</li>
 *   <li>每一步都写一条操作记录（操作人、时间、说明），详情页能看到。</li>
 * </ul>
 * 只有平台运营能调，角色由控制器检查。
 */
public class OrganizationOnboardingService {

    public static final int MAX_PAGE_SIZE = 50;
    public static final int MAX_NAME = 60;
    public static final int MAX_SUBJECT_NAME = 160;
    public static final int MAX_SCOPE = 500;
    public static final int MAX_NOTE = 500;
    public static final int MAX_REJECT_REASON = 200;
    public static final int MAX_DISPLAY_NAME = 40;
    public static final int MAX_FILE_NAME = 120;
    public static final long MAX_FILE_BYTES = 10L * 1024 * 1024;
    public static final int MAX_ATTACHMENTS = 10;
    public static final int OPERATION_HISTORY_LIMIT = 50;
    public static final int INITIAL_PASSWORD_LENGTH = 12;
    /** 统一社会信用代码：18 位数字或大写字母（不含 I、O、Z、S、V）。只校验格式，不做校验位计算。 */
    static final Pattern LICENSE_NUMBER = Pattern.compile("^[0-9A-HJ-NPQRTUWXY]{18}$");
    /** 登录名：小写字母开头，4–32 位小写字母、数字、下划线、短横线。 */
    static final Pattern LOGIN_NAME = Pattern.compile("^[a-z][a-z0-9_-]{3,31}$");
    private static final Pattern CITY_CODE = Pattern.compile("^[0-9]{6}$");
    private static final String PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    private static final Map<String, String> ROLE_LABELS = Map.of(
            "PROVIDER_OPERATOR", "机构操作员",
            "PROVIDER_ADMIN", "机构管理员",
            "LIVE_HOST", "直播主办（已停用）",
            "CUSTOMER", "客户");

    private final OrganizationOnboardingMapper mapper;
    private final OnboardingPorts.Cities cities;
    private final OnboardingPorts.PasswordHasher hasher;
    private final OnboardingPorts.QualificationFiles files;
    private final OnboardingPorts.ProviderProfiles providerProfiles;
    private final Clock clock;
    private final SecureRandom random;

    public OrganizationOnboardingService(
            OrganizationOnboardingMapper mapper,
            OnboardingPorts.Cities cities,
            OnboardingPorts.PasswordHasher hasher,
            OnboardingPorts.QualificationFiles files,
            OnboardingPorts.ProviderProfiles providerProfiles
    ) {
        this(mapper, cities, hasher, files, providerProfiles, Clock.systemUTC(), new SecureRandom());
    }

    OrganizationOnboardingService(
            OrganizationOnboardingMapper mapper,
            OnboardingPorts.Cities cities,
            OnboardingPorts.PasswordHasher hasher,
            OnboardingPorts.QualificationFiles files,
            OnboardingPorts.ProviderProfiles providerProfiles,
            Clock clock,
            SecureRandom random
    ) {
        this.mapper = mapper;
        this.cities = cities;
        this.hasher = hasher;
        this.files = files;
        this.providerProfiles = providerProfiles;
        this.clock = clock;
        this.random = random;
    }

    // ---- 机构 ----

    @Transactional(readOnly = true)
    public OpsOrganizationPageView organizations(String keyword, String typeCode, String qualificationStatusCode,
                                                 int page, int size) {
        if (page < 1 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("page is invalid");
        }
        String filterKeyword = keyword(keyword);
        String type = null;
        if (typeCode != null && !typeCode.isBlank()) {
            String selected = typeCode.trim().toUpperCase(Locale.ROOT);
            type = Set.of("PROCUREMENT", "REVIEW_PENDING", "IDENTITY_PENDING", "MERCHANT", "SERVICE_PROVIDER",
                    "ACTIVITY_ORGANIZER", "VENUE_OPERATOR").contains(selected) ? selected
                    : parse(OpsOrganizationType.class, typeCode, "type").name();
        }
        String status = qualificationStatusCode == null || qualificationStatusCode.isBlank()
                ? null : parse(OpsQualificationStatus.class, qualificationStatusCode, "qualification status").name();
        long total = mapper.countOrganizations(filterKeyword, type, status);
        List<OrganizationRow> rows = mapper.findOrganizations(filterKeyword, type, status, size,
                Math.multiplyExact(page - 1, size));
        Map<UUID, List<BusinessIdentityView>> businesses = new LinkedHashMap<>();
        if (!rows.isEmpty()) {
            for (var entry : mapper.listBusinesses(rows.stream().map(OrganizationRow::organizationId).toList())) {
                businesses.computeIfAbsent(entry.organizationId(), ignored -> new ArrayList<>())
                        .add(new BusinessIdentityView(entry.kind(), entry.status(), entry.version(), entry.reason()));
            }
        }
        List<OpsOrganizationView> items = rows.stream()
                .map(row -> organizationView(row, businesses.getOrDefault(row.organizationId(), List.of()))).toList();
        return new OpsOrganizationPageView(page, size, total, (long) page * size < total, items);
    }

    /** 新建机构。同一个幂等键、同样的内容再提交，返回第一次建的那家（created 为 false）；内容不同时拒绝。 */
    @Transactional
    public OpsOrganizationCreated create(UUID idempotencyKey, String typeCode, String name, String cityCode,
                                         String rawCreditCode, Operator operator) {
        return create(idempotencyKey, typeCode, name, cityCode, rawCreditCode, null, operator);
    }

    @Transactional
    public OpsOrganizationCreated create(UUID idempotencyKey, String typeCode, String name, String cityCode,
                                         String rawCreditCode, List<String> requested, Operator operator) {
        requireOperator(operator);
        List<String> kinds = requested == null ? List.of() : BusinessKind.requested(requested);
        if (!kinds.isEmpty() && !"PROVIDER".equals(typeCode)) {
            throw new IllegalArgumentException("only operating organizations can apply");
        }
        if (idempotencyKey == null) {
            throw new IllegalArgumentException("idempotency key is required");
        }
        OpsOrganizationType type = parse(OpsOrganizationType.class, typeCode, "type");
        String organizationName = text(name, MAX_NAME, "name");
        String city = city(cityCode);
        String creditCode = rawCreditCode == null ? null : rawCreditCode.strip().toUpperCase(Locale.ROOT);
        mapper.lockSignupKey(idempotencyKey);
        UUID existing = mapper.findOrganizationByCreateKey(idempotencyKey);
        if (existing != null) {
            OrganizationRow row = mapper.findOrganization(existing);
            if (row == null || !type.name().equals(mapper.findInitialType(existing))
                    || !kinds.equals(mapper.initialBusinesses(existing))
                    || !row.organizationName().equals(organizationName) || !city.equals(row.cityCode())
                    || (creditCode != null && !creditCode.equals(row.creditCode()))) {
                throw new OnboardingException(Error.IDEMPOTENCY_CONFLICT);
            }
            return new OpsOrganizationCreated(detail(existing), false);
        }
        if (creditCode == null || !LICENSE_NUMBER.matcher(creditCode).matches()) {
            throw new IllegalArgumentException("license number is invalid");
        }
        requireAvailableCredit(null, creditCode);
        if (mapper.hasUnidentifiedName(organizationName)) throw new OnboardingException(Error.SUBJECT_UNVERIFIED);
        OffsetDateTime at = now();
        UUID id = mapper.insertOrganization(organizationCode(at), organizationName, type.name(), city, idempotencyKey,
                at);
        if (id == null) {
            throw new OnboardingException(Error.IDEMPOTENCY_CONFLICT);
        }
        mapper.bindCreditCode(id, creditCode);
        initialBusinesses(id, kinds, operator, at);
        record(id, OpsOrganizationAction.CREATE,
                "新建" + typeLabel(type) + "“" + organizationName + "”，城市 " + cityLabel(city), operator, at);
        return new OpsOrganizationCreated(detail(id), true);
    }

    @Transactional(readOnly = true)
    public OpsOrganizationDetailView organization(UUID organizationId) {
        return detail(requireOrganization(organizationId).organizationId());
    }

    // ---- 资质资料与审核 ----

    /** Saving a working copy never withdraws an existing approval. Only formal submission changes the listing gate. */
    @Transactional
    public OpsOrganizationDetailView saveDraft(UUID id, QualificationDraft draft, Operator actor) {
        return writeMaterials(id, draft, actor, false);
    }

    @Transactional
    public OpsOrganizationDetailView submitQualification(UUID id, QualificationDraft draft, Operator actor) {
        return writeMaterials(id, draft, actor, true);
    }

    private OpsOrganizationDetailView writeMaterials(UUID organizationId, QualificationDraft draft, Operator actor,
                                                      boolean submit) {
        requireOperator(actor);
        if (draft == null) throw new IllegalArgumentException("qualification is required");
        UUID id = lock(organizationId);
        QualificationRow row = editable(id);
        checkVersion(row, draft.version());
        String subject = submit ? text(draft.subjectName(), MAX_SUBJECT_NAME, "subject name")
                : optionalText(draft.subjectName(), MAX_SUBJECT_NAME, "subject name");
        String license = optionalText(draft.licenseNumber(), 18, "license number");
        if (license != null) license = license.toUpperCase(Locale.ROOT);
        if (submit && (license == null || !LICENSE_NUMBER.matcher(license).matches())) {
            throw new IllegalArgumentException("license number is invalid");
        }
        if (license != null && LICENSE_NUMBER.matcher(license).matches()) {
            requireMatchingCredit(id, license);
        }
        if (submit && !hasLicense(id)) throw new OnboardingException(Error.QUALIFICATION_INCOMPLETE);
        OffsetDateTime at = now();
        mapper.writeQualification(id, subject, license, optionalText(draft.businessScope(), MAX_SCOPE, "business scope"),
                optionalText(draft.qualificationNote(), MAX_NOTE, "qualification note"),
                submit ? "SUBMITTED" : "NOT_SUBMITTED", actor.accountId(), at);
        mapper.markEditor(id, actor.accountId());
        if (submit) {
            withdrawReview(id, at);
            mapper.snapshot(id, "SUBMITTED", actor.accountId(), at);
        }
        record(id, submit ? OpsOrganizationAction.QUALIFICATION_SUBMIT : OpsOrganizationAction.QUALIFICATION_DRAFT,
                submit ? "提交资质审核" : "保存资质草稿", actor, at);
        return detail(id);
    }

    private void requireAvailableCredit(UUID id, String code) {
        mapper.lockCreditCode(code);
        if (mapper.hasOtherSubject(code, id)) throw new OnboardingException(Error.SUBJECT_EXISTS);
    }

    private void requireMatchingCredit(UUID id, String code) {
        requireAvailableCredit(id, code);
        if (mapper.hasConflictingSubjectIdentity(id, code)) throw new OnboardingException(Error.SUBJECT_MISMATCH);
    }

    private boolean hasLicense(UUID id) {
        return mapper.findAttachments(id).stream().anyMatch(a -> "BUSINESS_LICENSE".equals(a.purpose()));
    }

    private QualificationRow editable(UUID id) {
        QualificationRow row = mapper.findQualification(id);
        if (row != null && !"NOT_SUBMITTED".equals(row.status())) throw new OnboardingException(Error.QUALIFICATION_LOCKED);
        return row;
    }

    private void checkVersion(QualificationRow row, Integer version) {
        if (!java.util.Objects.equals(row == null ? null : Integer.valueOf(row.version()), version)) {
            throw new OnboardingException(Error.VERSION_CONFLICT);
        }
    }

    private void writeWorkingCopy(UUID id, QualificationRow row, Operator actor, OffsetDateTime at) {
        mapper.writeQualification(id, row == null ? null : row.subjectName(), row == null ? null : row.licenseNumber(),
                row == null ? null : row.businessScope(), row == null ? null : row.qualificationNote(), "NOT_SUBMITTED",
                actor.accountId(), at);
        mapper.markEditor(id, actor.accountId());
    }

    @Transactional
    public OpsOrganizationDetailView reopenMaterials(UUID organizationId, Integer version, boolean withdraw, Operator actor) {
        requireOperator(actor);
        UUID id = lock(organizationId);
        QualificationRow row = mapper.findQualification(id);
        checkVersion(row, version);
        boolean canReopen = row == null ? !withdraw && requireOrganization(id).qualificationReviewedAt() != null
                : withdraw ? "SUBMITTED".equals(row.status()) : Set.of("APPROVED", "REJECTED").contains(row.status());
        if (!canReopen) {
            throw new OnboardingException(Error.QUALIFICATION_LOCKED);
        }
        OffsetDateTime at = now();
        if (row == null || "APPROVED".equals(row.status())) mapper.clearEditors(id);
        writeWorkingCopy(id, row, actor, at);
        if (withdraw) mapper.snapshot(id, "WITHDRAWN", actor.accountId(), at);
        record(id, withdraw ? OpsOrganizationAction.QUALIFICATION_WITHDRAW : OpsOrganizationAction.QUALIFICATION_CHANGE,
                withdraw ? "撤回本版资质申请" : "开始补正或变更资质", actor, at);
        return detail(id);
    }

    @Transactional
    public OpsOrganizationDetailView withdrawAssisted(UUID organizationId, Integer version, Operator actor) {
        requireOperator(actor);
        UUID id = lock(organizationId);
        if (!mapper.submittedBy(id, actor.accountId())) throw new OnboardingException(Error.QUALIFICATION_LOCKED);
        return reopenMaterials(id, version, true, actor);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public OpsQualificationReviewPage qualificationReviewPage(UUID organizationId, Operator actor) {
        requireOperator(actor);
        OpsOrganizationDetailView detail = detail(organizationId);
        boolean canReview = detail.qualification() != null
                && detail.qualification().status() == OpsQualificationStatus.SUBMITTED
                && !mapper.submittedBy(organizationId, actor.accountId());
        return new OpsQualificationReviewPage(detail, canReview);
    }

    /** 对已提交的版本核对营业执照或写明退回原因。 */
    @Transactional
    public OpsOrganizationDetailView review(UUID organizationId, String decisionCode, String reason, Integer version,
                                            Operator operator) {
        return review(organizationId, decisionCode, reason, version, null, operator);
    }

    @Transactional
    public OpsOrganizationDetailView review(UUID organizationId, String decisionCode, String reason, Integer version,
                                            UUID confirmedLegacyLicense, Operator operator) {
        requireOperator(operator);
        OpsReviewDecision decision = parse(OpsReviewDecision.class, decisionCode, "decision");
        String rejectReason = decision == OpsReviewDecision.REJECT
                ? text(reason, MAX_REJECT_REASON, "reason")
                : optionalText(reason, MAX_REJECT_REASON, "reason");
        if (version == null) {
            throw new IllegalArgumentException("version is required");
        }
        UUID id = lock(organizationId);
        QualificationRow current = mapper.findQualification(id);
        if (current == null || !OpsQualificationStatus.SUBMITTED.name().equals(current.status())) {
            throw new OnboardingException(Error.QUALIFICATION_NOT_PENDING);
        }
        if (current.version() != version) {
            throw new OnboardingException(Error.VERSION_CONFLICT);
        }
        if (mapper.submittedBy(id, operator.accountId())) throw new OnboardingException(Error.QUALIFICATION_SELF_REVIEW);
        if (decision == OpsReviewDecision.APPROVE && !hasLicense(id)) {
            AttachmentRow legacy = confirmedLegacyLicense == null ? null : mapper.findAttachment(id, confirmedLegacyLicense);
            if (legacy == null || !"LEGACY".equals(legacy.purpose())) throw new OnboardingException(Error.QUALIFICATION_INCOMPLETE);
            mapper.setAttachmentPurpose(id, confirmedLegacyLicense, "BUSINESS_LICENSE");
        }
        OffsetDateTime at = now();
        String status = decision == OpsReviewDecision.APPROVE
                ? OpsQualificationStatus.APPROVED.name() : OpsQualificationStatus.REJECTED.name();
        if (decision == OpsReviewDecision.APPROVE) {
            requireMatchingCredit(id, current.licenseNumber());
            mapper.bindCreditCode(id, current.licenseNumber());
        }
        if (mapper.reviewQualification(id, status, decision == OpsReviewDecision.REJECT ? rejectReason : null,
                operator.accountId(), version, at) != 1) {
            throw new OnboardingException(Error.VERSION_CONFLICT);
        }
        mapper.snapshot(id, status, operator.accountId(), at);
        mapper.updateQualificationReviewedAt(id, decision == OpsReviewDecision.APPROVE ? at : null, at);
        if (decision == OpsReviewDecision.APPROVE) {
            record(id, OpsOrganizationAction.QUALIFICATION_APPROVE,
                    "资质审核通过" + (rejectReason == null ? "" : "：" + rejectReason), operator, at);
        } else {
            record(id, OpsOrganizationAction.QUALIFICATION_REJECT, "资质审核驳回：" + rejectReason, operator, at);
        }
        return detail(id);
    }

    // ---- 附件 ----

    /** 上传一份资质附件（PDF、JPEG、PNG，≤10 MB，每家最多 10 份）。类型按文件头判断，不信客户端给的类型。 */
    @Transactional
    public OpsOrganizationDetailView addAttachment(UUID organizationId, String fileName, byte[] content,
                                                   Operator operator) {
        return addAttachment(organizationId, fileName, content, "SUPPORTING", operator);
    }

    @Transactional
    public OpsOrganizationDetailView addAttachment(UUID organizationId, String fileName, byte[] content, String purpose,
                                                  Operator operator) {
        validatePurpose(purpose);
        requireOperator(operator);
        String name = fileName(fileName);
        if (content == null || content.length == 0 || content.length > MAX_FILE_BYTES) {
            throw new IllegalArgumentException("file size is invalid");
        }
        String contentType = sniff(content);
        UUID id = lock(organizationId);
        QualificationRow draft = editable(id);
        if (mapper.findAttachments(id).size() >= MAX_ATTACHMENTS) {
            throw new OnboardingException(Error.ATTACHMENT_LIMIT);
        }
        UUID attachmentId = UUID.randomUUID();
        String key = "organizations/" + id + "/qualification/" + attachmentId;
        try {
            files.put(key, content);
        } catch (OnboardingPorts.FileStoreUnavailableException unavailable) {
            throw new OnboardingException(Error.FILE_STORE_UNAVAILABLE);
        }
        OffsetDateTime at = now();
        mapper.insertAttachment(attachmentId, id, name, contentType, content.length, sha256(content), key, purpose,
                operator.accountId(), at);
        writeWorkingCopy(id, draft, operator, at);
        record(id, OpsOrganizationAction.ATTACHMENT_ADD, "上传资质附件“" + name + "”", operator, at);
        return detail(id);
    }

    @Transactional
    public OpsOrganizationDetailView removeAttachment(UUID organizationId, UUID attachmentId, Operator operator) {
        requireOperator(operator);
        if (attachmentId == null) {
            throw new IllegalArgumentException("attachment is required");
        }
        UUID id = lock(organizationId);
        QualificationRow draft = editable(id);
        AttachmentRow attachment = mapper.findAttachment(id, attachmentId);
        if (attachment == null) {
            throw new OnboardingException(Error.NOT_FOUND);
        }
        OffsetDateTime at = now();
        mapper.removeAttachment(id, attachmentId, operator.accountId(), at);
        writeWorkingCopy(id, draft, operator, at);
        record(id, OpsOrganizationAction.ATTACHMENT_REMOVE, "移除资质附件“" + attachment.fileName() + "”", operator, at);
        return detail(id);
    }

    private static void validatePurpose(String purpose) {
        if (!"BUSINESS_LICENSE".equals(purpose) && !"SUPPORTING".equals(purpose)) {
            throw new IllegalArgumentException("unknown attachment purpose");
        }
    }

    @Transactional
    public OpsOrganizationDetailView classifyAttachment(UUID organizationId, UUID fileId, String purpose, Operator actor) {
        requireOperator(actor);
        validatePurpose(purpose);
        UUID id = lock(organizationId);
        QualificationRow draft = editable(id);
        if (mapper.setAttachmentPurpose(id, fileId, purpose) != 1) throw new OnboardingException(Error.NOT_FOUND);
        OffsetDateTime at = now();
        writeWorkingCopy(id, draft, actor, at);
        record(id, OpsOrganizationAction.QUALIFICATION_DRAFT, "确认资质附件用途", actor, at);
        return detail(id);
    }

    @Transactional(readOnly = true)
    public OpsAttachmentContent attachmentContent(UUID organizationId, UUID attachmentId) {
        UUID id = requireOrganization(organizationId).organizationId();
        AttachmentRow attachment = attachmentId == null ? null : mapper.findAttachment(id, attachmentId);
        if (attachment == null) {
            throw new OnboardingException(Error.NOT_FOUND);
        }
        try {
            return new OpsAttachmentContent(attachment.fileName(), attachment.contentType(),
                    files.read(attachment.storageKey()));
        } catch (OnboardingPorts.FileStoreUnavailableException unavailable) {
            throw new OnboardingException(Error.FILE_STORE_UNAVAILABLE);
        }
    }

    // ---- 账号与角色 ----

    /** 给机构建一个账号并授角色（至少一个）。初始口令由服务端生成，只在返回里出现这一次。 */
    @Transactional
    public OpsAccountCreatedView createAccount(UUID organizationId, String loginName, String displayName,
                                               Collection<String> roleCodes, Operator operator) {
        requireOperator(operator);
        String login = loginName == null ? "" : loginName.strip();
        if (!LOGIN_NAME.matcher(login).matches()) {
            throw new IllegalArgumentException("login name is invalid");
        }
        String name = text(displayName, MAX_DISPLAY_NAME, "display name");
        UUID id = lock(organizationId);
        OpsOrganizationType type = OpsOrganizationType.valueOf(mapper.findOrganization(id).organizationType());
        Set<OpsGrantableRole> roles = roles(roleCodes, type);
        if (roles.isEmpty()) {
            throw new IllegalArgumentException("at least one role is required");
        }
        if (roles.contains(OpsGrantableRole.PROVIDER_ADMIN)) {
            roles.add(OpsGrantableRole.PROVIDER_OPERATOR);
        }
        OffsetDateTime at = now();
        String password = initialPassword();
        UUID accountId = mapper.insertAccount(login, name, hasher.hash(password), id, at);
        if (accountId == null) {
            throw new OnboardingException(Error.LOGIN_NAME_TAKEN);
        }
        mapper.insertMember(id, accountId, at);
        for (OpsGrantableRole role : roles) {
            mapper.grantRole(accountId, role.name(), role.organizationScoped() ? id : null);
        }
        record(id, OpsOrganizationAction.ACCOUNT_CREATE,
                "新建账号 " + login + "（" + name + "），角色：" + roleLabels(roles), operator, at);
        OpsAccountView account = accounts(id).stream()
                .filter(candidate -> candidate.accountId().equals(accountId))
                .findFirst()
                .orElseThrow();
        return new OpsAccountCreatedView(account, password);
    }

    /**
     * 把账号在这家机构能授的角色改成给定的这些（可以为空，表示全部收回）；不在可授范围里的角色不动。
     * 有改动时令牌版本加一，账号要重新登录。
     */
    @Transactional
    public OpsOrganizationDetailView replaceRoles(UUID organizationId, UUID accountId, Collection<String> roleCodes,
                                                  Operator operator) {
        requireOperator(operator);
        if (accountId == null) {
            throw new IllegalArgumentException("account is required");
        }
        UUID id = lock(organizationId);
        OpsOrganizationType type = OpsOrganizationType.valueOf(mapper.findOrganization(id).organizationType());
        Set<OpsGrantableRole> wanted = roles(roleCodes, type);
        if (wanted.contains(OpsGrantableRole.PROVIDER_ADMIN)) {
            wanted.add(OpsGrantableRole.PROVIDER_OPERATOR);
        }
        AccountRow account = mapper.lockAccount(id, accountId);
        if (account == null) {
            throw new OnboardingException(Error.NOT_FOUND);
        }
        OffsetDateTime at = now();
        Set<String> current = mapper.findAccountRoles(id, List.of(accountId)).stream()
                .map(AccountRoleRow::roleCode)
                .collect(Collectors.toSet());
        if ("ACTIVE".equals(account.status())
                && current.contains(OpsGrantableRole.PROVIDER_ADMIN.name())
                && !wanted.contains(OpsGrantableRole.PROVIDER_ADMIN)
                && mapper.countActiveRoleHolders(id, OpsGrantableRole.PROVIDER_ADMIN.name(), accountId) == 0
                && (wanted.contains(OpsGrantableRole.PROVIDER_OPERATOR)
                        || mapper.countActiveRoleHolders(id, OpsGrantableRole.PROVIDER_OPERATOR.name(), accountId) > 0)) {
            throw new OnboardingException(Error.LAST_ADMIN_REQUIRED);
        }
        List<OpsGrantableRole> granted = new ArrayList<>();
        List<OpsGrantableRole> revoked = new ArrayList<>();
        for (OpsGrantableRole role : OpsGrantableRole.forType(type)) {
            UUID scope = role.organizationScoped() ? id : null;
            if (wanted.contains(role) && !current.contains(role.name())) {
                if (mapper.grantRole(accountId, role.name(), scope) != 1) {
                    throw new OnboardingException(Error.VERSION_CONFLICT);
                }
                granted.add(role);
            } else if (!wanted.contains(role) && current.contains(role.name())) {
                if (role == OpsGrantableRole.CUSTOMER && mapper.hasProcurementMembership(accountId)) {
                    throw new OnboardingException(Error.CUSTOMER_ROLE_IN_USE);
                }
                if (mapper.revokeRole(accountId, role.name(), scope) != 1) {
                    throw new OnboardingException(Error.VERSION_CONFLICT);
                }
                revoked.add(role);
            }
        }
        if (!granted.isEmpty() || !revoked.isEmpty()) {
            mapper.bumpTokenVersion(accountId, at);
            List<String> parts = new ArrayList<>();
            if (!granted.isEmpty()) {
                parts.add("授予 " + roleLabels(granted));
            }
            if (!revoked.isEmpty()) {
                parts.add("收回 " + roleLabels(revoked));
            }
            record(id, OpsOrganizationAction.ROLES_CHANGE,
                    "账号 " + account.loginName() + "：" + String.join("，", parts) + "（需重新登录）", operator, at);
        }
        return detail(id);
    }

    // ---- 服务商资料 ----

    @Transactional(readOnly = true)
    public List<String> effectiveBusinesses(UUID userId, UUID organizationId) {
        if (userId == null || organizationId == null) return List.of();
        return mapper.effectiveBusinesses(userId, organizationId);
    }

    void initialBusinesses(UUID id, List<String> kinds, Operator actor, OffsetDateTime at) {
        for (String kind : kinds) {
            mapper.writeBusiness(id, kind, "PENDING", null, true, actor.accountId(), "APPLY", at);
            record(id, OpsOrganizationAction.BUSINESS_APPLY, "申请经营身份 · " + BusinessKind.require(kind).label, actor, at);
        }
    }

    /** 企业只能申请。运营审核申请或在核实后为未申请的存量企业直接开通。 */
    @Transactional
    public OpsOrganizationDetailView reviewBusiness(UUID id, String kind, String action, Integer version,
                                                     String reason, Operator actor) {
        if (action == null || !Set.of("OPEN", "APPROVE", "REJECT").contains(action)) {
            throw new IllegalArgumentException("invalid review decision");
        }
        return changeBusiness(id, kind, action, version, reason, actor);
    }

    @Transactional
    public OpsOrganizationDetailView applyBusiness(UUID id, String kind, Integer version, Operator actor) {
        return changeBusiness(id, kind, "APPLY", version, null, actor);
    }

    private OpsOrganizationDetailView changeBusiness(UUID id, String kind, String action, Integer version,
                                                      String reason, Operator actor) {
        requireOperator(actor);
        BusinessKind business = BusinessKind.require(kind);
        if (version == null || version < 0) throw new IllegalArgumentException("business version is required");
        boolean apply = "APPLY".equals(action);
        boolean reject = "REJECT".equals(action);
        String note = reject ? text(reason, MAX_REJECT_REASON, "reason") : null;
        OrganizationRow row = requireOrganization(lock(id));
        if (!"PROVIDER".equals(row.organizationType()) || !"ACTIVE".equals(row.status())) {
            throw new OnboardingException(Error.BUSINESS_NOT_ALLOWED);
        }
        var old = mapper.businesses(id).stream().filter(b -> b.kind().equals(kind)).findFirst().orElse(null);
        int current = old == null ? 0 : old.version();
        if (current != version) {
            if (old != null && version == current - 1 && action.equals(old.lastAction())
                    && actor.accountId().equals(old.changedBy()) && java.util.Objects.equals(note, old.reason())) {
                return detail(id);
            }
            throw new OnboardingException(Error.VERSION_CONFLICT);
        }
        if (!apply && row.qualificationReviewedAt() == null) {
            throw new OnboardingException(Error.QUALIFICATION_NOT_APPROVED);
        }
        boolean allowed = switch (action) {
            case "APPLY" -> old == null || "REJECTED".equals(old.status());
            case "OPEN" -> old == null;
            case "APPROVE", "REJECT" -> old != null && "PENDING".equals(old.status());
            default -> false;
        };
        if (!allowed) throw new OnboardingException(Error.BUSINESS_NOT_ALLOWED);
        // 运营代建时勾选意向不属于企业自行提交。自助申请仍不得自行审核。
        if (!apply && old != null && actor.accountId().equals(old.changedBy())
                && !mapper.assistedAtCreation(id, kind, actor.accountId())) {
            throw new OnboardingException(Error.QUALIFICATION_SELF_REVIEW);
        }
        OffsetDateTime at = now();
        String next = apply ? "PENDING" : reject ? "REJECTED" : "ACTIVE";
        mapper.writeBusiness(id, kind, next, note, false, actor.accountId(), action, at);
        record(id, OpsOrganizationAction.valueOf("BUSINESS_" + action),
                (apply ? "申请" : reject ? "驳回" : "开通") + "经营身份 · " + business.label
                        + (note == null ? "" : "，原因 " + note), actor, at);
        if (business == BusinessKind.SERVICE_PROVIDER && "ACTIVE".equals(next)) {
            return openProviderProfile(id, actor);
        }
        return detail(id);
    }

    /**
     * 开通服务商资料（S6-01）：在用的经营机构、资质审核通过后，经端口在巡检模块建一行服务商资料。之后专业服务、巡检服务详情
     * 带出服务商，服务商主页能打开，需求能邀请它，机构操作员能在工作台提交主页资料（平台运营在“服务商资料审核”里审）。
     * 幂等：已开通的直接返回详情，不再检查资质、不记操作记录；停用的恢复在用。
     */
    @Transactional
    public OpsOrganizationDetailView openProviderProfile(UUID organizationId, Operator operator) {
        requireOperator(operator);
        UUID id = lock(organizationId);
        OrganizationRow row = mapper.findOrganization(id);
        if (!OpsOrganizationType.PROVIDER.name().equals(row.organizationType()) || !"ACTIVE".equals(row.status())) {
            throw new OnboardingException(Error.PROVIDER_PROFILE_NOT_APPLICABLE);
        }
        if (mapper.businesses(id).stream().noneMatch(b -> b.kind().equals("SERVICE_PROVIDER") && b.status().equals("ACTIVE"))) {
            throw new OnboardingException(Error.BUSINESS_NOT_ALLOWED);
        }
        if (providerProfiles.status(id) == OnboardingPorts.ProviderProfileStatus.ACTIVE) {
            return detail(id);
        }
        // “资质已审核”只看机构上的审核通过时间（R6-4），开通也按它判断。
        if (row.qualificationReviewedAt() == null) {
            throw new OnboardingException(Error.QUALIFICATION_NOT_APPROVED);
        }
        OnboardingPorts.ProviderProfileStatus before = providerProfiles.open(id);
        if (before != OnboardingPorts.ProviderProfileStatus.ACTIVE) {
            record(id, OpsOrganizationAction.PROVIDER_PROFILE_OPEN,
                    before == OnboardingPorts.ProviderProfileStatus.DISABLED
                            ? "恢复服务商资料：服务商主页、需求邀请和工作台“服务商资料”重新可用"
                            : "开通服务商资料：服务商主页、需求邀请和工作台“服务商资料”可用，主页资料待机构提交、平台审核",
                    operator, now());
        }
        return detail(id);
    }

    // ---- 内部 ----

    private OpsOrganizationDetailView detail(UUID id) {
        OrganizationRow row = mapper.findOrganization(id);
        if (row == null) {
            throw new OnboardingException(Error.NOT_FOUND);
        }
        QualificationRow qualification = mapper.findQualification(id);
        List<OpsAttachmentView> attachments = mapper.findAttachments(id).stream()
                .map(attachment -> new OpsAttachmentView(attachment.id(), attachment.fileName(),
                        attachment.contentType(), attachment.sizeBytes(), attachment.uploadedAt(), attachment.purpose()))
                .toList();
        OpsOrganizationType type = OpsOrganizationType.valueOf(row.organizationType());
        OnboardingPorts.ProviderProfileStatus providerProfile = type == OpsOrganizationType.PROVIDER
                ? providerProfiles.status(id) : null;
        List<BusinessIdentityView> businesses = mapper.businesses(id).stream().map(entry -> new BusinessIdentityView(
                entry.kind(), entry.status(), entry.version(), entry.reason())).toList();
        return new OpsOrganizationDetailView(organizationView(row, businesses),
                qualification == null ? null : new OpsQualificationView(qualification.subjectName(),
                        qualification.licenseNumber(), qualification.businessScope(),
                        qualification.qualificationNote(), OpsQualificationStatus.valueOf(qualification.status()),
                        qualification.submittedAt(), qualification.reviewedAt(), qualification.rejectReason(),
                        qualification.submittedByName(), mapper.qualificationHistory(id), qualification.version()),
                attachments, accounts(id), OpsGrantableRole.forType(type), providerProfile);
    }

    private List<OpsAccountView> accounts(UUID organizationId) {
        List<AccountRow> rows = mapper.findAccounts(organizationId);
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<UUID, Set<String>> roles = new LinkedHashMap<>();
        for (AccountRoleRow role : mapper.findAccountRoles(organizationId,
                rows.stream().map(AccountRow::accountId).toList())) {
            roles.computeIfAbsent(role.accountId(), ignored -> new TreeSet<>()).add(role.roleCode());
        }
        return rows.stream()
                .map(row -> new OpsAccountView(row.accountId(), row.loginName(), row.displayName(), row.status(),
                        List.copyOf(roles.getOrDefault(row.accountId(), Set.of())), row.createdAt()))
                .toList();
    }

    private OpsOrganizationView organizationView(OrganizationRow row, List<BusinessIdentityView> businesses) {
        return new OpsOrganizationView(row.organizationId(), row.organizationCode(), row.organizationName(),
                OpsOrganizationType.valueOf(row.organizationType()), row.cityCode(),
                row.cityCode() == null ? null : cities.cityName(row.cityCode()).orElse(null), row.status(),
                OpsQualificationStatus.valueOf(row.qualificationStatus()), row.qualificationReviewedAt(),
                row.createdAt(), row.creditCode(), row.procurementEnabled(), List.copyOf(businesses));
    }

    private OrganizationRow requireOrganization(UUID organizationId) {
        OrganizationRow row = organizationId == null ? null : mapper.findOrganization(organizationId);
        if (row == null) {
            throw new OnboardingException(Error.NOT_FOUND);
        }
        return row;
    }

    private UUID lock(UUID organizationId) {
        UUID id = organizationId == null ? null : mapper.lockOrganization(organizationId);
        if (id == null) {
            throw new OnboardingException(Error.NOT_FOUND);
        }
        return id;
    }

    /** 资料改了：上一次的审核结果作废，App 上的“资质已审核”先撤下，经营机构已上架的商品和服务也先不可见（V013）。 */
    private void withdrawReview(UUID id, OffsetDateTime at) {
        mapper.updateQualificationReviewedAt(id, null, at);
    }



    private void record(UUID organizationId, OpsOrganizationAction action, String detail, Operator operator,
                        OffsetDateTime at) {
        mapper.insertOperation(organizationId, action.name(), clip(detail, 500), operator.accountId(),
                clip(operator.displayName(), 80), at);
    }

    private Set<OpsGrantableRole> roles(Collection<String> roleCodes, OpsOrganizationType type) {
        if (roleCodes == null) {
            throw new IllegalArgumentException("roles are required");
        }
        Set<OpsGrantableRole> roles = EnumSet.noneOf(OpsGrantableRole.class);
        for (String code : roleCodes) {
            OpsGrantableRole role;
            try {
                role = parse(OpsGrantableRole.class, code, "role");
            } catch (IllegalArgumentException unknown) {
                throw new OnboardingException(Error.ROLE_NOT_GRANTABLE);
            }
            if (role.organizationType() != type) {
                throw new OnboardingException(Error.ROLE_NOT_GRANTABLE);
            }
            roles.add(role);
        }
        return roles;
    }

    private String city(String cityCode) {
        if (cityCode == null || !CITY_CODE.matcher(cityCode).matches()) {
            throw new IllegalArgumentException("city code is invalid");
        }
        if (cities.cityName(cityCode).isEmpty()) {
            throw new OnboardingException(Error.CITY_UNKNOWN);
        }
        return cityCode;
    }

    private String cityLabel(String cityCode) {
        return cities.cityName(cityCode).map(name -> name + "（" + cityCode + "）").orElse(cityCode);
    }

    /** 机构编码：ORG-北京日期-8 位随机十六进制，只给人看、给对账用，不当作关联键。 */
    String organizationCode(OffsetDateTime at) {
        byte[] bytes = new byte[4];
        random.nextBytes(bytes);
        return "ORG-" + at.atZoneSameInstant(BEIJING).format(DateTimeFormatter.BASIC_ISO_DATE) + "-"
                + HexFormat.of().withUpperCase().formatHex(bytes);
    }

    /** 12 位初始口令，大小写字母和数字都有，去掉了容易看错的 0、O、1、l、I。 */
    String initialPassword() {
        while (true) {
            StringBuilder password = new StringBuilder(INITIAL_PASSWORD_LENGTH);
            for (int i = 0; i < INITIAL_PASSWORD_LENGTH; i++) {
                password.append(PASSWORD_ALPHABET.charAt(random.nextInt(PASSWORD_ALPHABET.length())));
            }
            String value = password.toString();
            if (value.chars().anyMatch(Character::isUpperCase) && value.chars().anyMatch(Character::isLowerCase)
                    && value.chars().anyMatch(Character::isDigit)) {
                return value;
            }
        }
    }

    /** 按文件头判断类型；不是 PDF、JPEG、PNG 的一律拒绝。 */
    static String sniff(byte[] content) {
        if (startsWith(content, 0x25, 0x50, 0x44, 0x46, 0x2D)) {
            return "application/pdf";
        }
        if (startsWith(content, 0xFF, 0xD8, 0xFF)) {
            return "image/jpeg";
        }
        if (startsWith(content, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) {
            return "image/png";
        }
        throw new IllegalArgumentException("file type is not supported");
    }

    private static boolean startsWith(byte[] content, int... prefix) {
        if (content.length < prefix.length) {
            return false;
        }
        for (int i = 0; i < prefix.length; i++) {
            if ((content[i] & 0xFF) != prefix[i]) {
                return false;
            }
        }
        return true;
    }

    /** 文件名只留最后一段，去掉控制字符和路径分隔符，1–120 字。 */
    static String fileName(String raw) {
        String name = raw == null ? "" : raw.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1).replaceAll("\\p{Cntrl}", "").strip();
        if (name.isEmpty()) {
            throw new IllegalArgumentException("file name is required");
        }
        return clip(name, MAX_FILE_NAME);
    }

    private static String sha256(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String typeLabel(OpsOrganizationType type) {
        return type == OpsOrganizationType.PROVIDER ? "经营机构" : "企业客户";
    }

    private static String roleLabels(Collection<OpsGrantableRole> roles) {
        return roles.stream().map(role -> ROLE_LABELS.get(role.name())).collect(Collectors.joining("、"));
    }

    static String keyword(String keyword) {
        if (keyword == null) {
            return null;
        }
        String cleaned = keyword.replaceAll("[%_\\\\]", "").strip();
        if (cleaned.isEmpty()) {
            return null;
        }
        if (cleaned.codePointCount(0, cleaned.length()) > MAX_NAME) {
            throw new IllegalArgumentException("keyword is too long");
        }
        return cleaned;
    }

    private static String text(String value, int max, String what) {
        String trimmed = value == null ? "" : value.strip();
        if (trimmed.isEmpty() || trimmed.codePointCount(0, trimmed.length()) > max
                || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException(what + " is invalid");
        }
        return trimmed;
    }

    private static String optionalText(String value, int max, String what) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.strip();
        if (trimmed.codePointCount(0, trimmed.length()) > max
                || trimmed.chars().anyMatch(c -> Character.isISOControl(c) && c != '\n')) {
            throw new IllegalArgumentException(what + " is invalid");
        }
        return trimmed;
    }

    private static <E extends Enum<E>> E parse(Class<E> type, String code, String what) {
        if (code == null || code.isBlank()) {
            throw new IllegalArgumentException(what + " is required");
        }
        try {
            return Enum.valueOf(type, code.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException unknown) {
            throw new IllegalArgumentException(what + " is invalid", unknown);
        }
    }

    private static String clip(String value, int max) {
        return value.codePointCount(0, value.length()) <= max
                ? value
                : value.substring(0, value.offsetByCodePoints(0, max));
    }

    private static void requireOperator(Operator operator) {
        if (operator == null || operator.accountId() == null || operator.displayName() == null
                || operator.displayName().isBlank()) {
            throw new IllegalArgumentException("operator is required");
        }
    }

    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    /** 谁在操作（平台运营的账号和显示名），写进操作记录。 */
    public record Operator(UUID accountId, String displayName) {
    }

    /** 资质资料。version：第一次录入不带，修改时带详情里读到的版本号。 */
    public record QualificationDraft(String subjectName, String licenseNumber, String businessScope,
                                     String qualificationNote, Integer version) {
    }
}
