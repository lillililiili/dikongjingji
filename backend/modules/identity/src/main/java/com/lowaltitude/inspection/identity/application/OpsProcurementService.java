package com.lowaltitude.inspection.identity.application;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OrganizationOnboardingService.Operator;
import com.lowaltitude.inspection.identity.application.account.AccountException;
import com.lowaltitude.inspection.identity.application.account.EnterpriseService;
import com.lowaltitude.inspection.identity.domain.PersonalCustomerOrganization;
import com.lowaltitude.inspection.identity.infrastructure.persistence.AccountMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProcurementMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProcurementMapper.Member;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProcurementMapper.Subject;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 平台在法人原档授权采购；工作台员工角色和默认登录机构另行管理。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class OpsProcurementService {
    private final ProcurementMapper procurement;
    private final OrganizationOnboardingMapper organizations;
    private final AccountMapper accounts;
    private final OrganizationOnboardingService onboarding;
    private final OnboardingPorts.PasswordHasher hasher;

    public OpsProcurementService(ProcurementMapper procurement, OrganizationOnboardingMapper organizations,
                                 AccountMapper accounts, OrganizationOnboardingService onboarding,
                                 OnboardingPorts.PasswordHasher hasher) {
        this.procurement = procurement;
        this.organizations = organizations;
        this.accounts = accounts;
        this.onboarding = onboarding;
        this.hasher = hasher;
    }

    public record View(boolean operating, boolean procurementEnabled, String creditCode, List<Member> members) {}
    public record GrantResult(View procurement, String initialPassword) {}
    public record AccountInput(String loginName, boolean createAccount, String displayName) {}
    private record Grantee(UUID id, String password) {}

    enum Refusal implements OpsError {
        DISABLED(409, "机构已停用"),
        CREDIT_CONFLICT(409, "信用代码与现有档案冲突，请核对原机构档案"),
        ALREADY_OPEN(409, "采购已开通，请在采购成员中管理账号"),
        NOT_OPEN(409, "请先开通企业采购并指定首位管理员"),
        ACCOUNT_MISSING(404, "未找到此登录名的在用账号"),
        MEMBER_EXISTS(409, "该账号已是采购成员，请在成员列表调整角色");

        private final int status;
        private final String message;
        Refusal(int status, String message) { this.status = status; this.message = message; }
        public int httpStatus() { return status; }
        public String code() { return "OPS_PROCUREMENT_" + name(); }
        public String message() { return message; }
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public View read(UUID id) {
        Subject subject = procurement.subject(id);
        if (subject == null) throw new OnboardingException(OnboardingException.Error.NOT_FOUND);
        return new View(subject.operating(), subject.enabled(), subject.displayCode(),
                subject.enabled() ? procurement.members(id) : List.of());
    }

    @Transactional
    public GrantResult open(UUID id, String rawCode, AccountInput input, Operator operator) {
        String code = rawCode == null ? "" : rawCode.strip().toUpperCase(Locale.ROOT);
        if (!OrganizationOnboardingService.LICENSE_NUMBER.matcher(code).matches()) {
            throw new IllegalArgumentException("invalid credit code");
        }
        String login = login(input);
        lockOrganization(id);
        UUID existingUser = procurement.lockAccountByLogin(login);
        Subject subject = lockProcurement(id);
        procurement.lockCreditCode(code);
        if (differs(subject.creditCode(), code) || differs(subject.enterpriseCode(), code)
                || differs(subject.licenseNumber(), code) || procurement.hasOtherSubject(code, id)) {
            throw new OpsException(Refusal.CREDIT_CONFLICT);
        }
        if (subject.enabled()) {
            if (existingUser != null && EnterpriseService.ADMIN.equals(accounts.findMemberRole(id, existingUser))) {
                return new GrantResult(read(id), null);
            }
            throw new OpsException(Refusal.ALREADY_OPEN);
        }
        if (procurement.bindCreditCode(id, code) != 1) throw new OpsException(Refusal.CREDIT_CONFLICT);
        OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC);
        Grantee first = resolve(input, login, existingUser, at);
        if (subject.enterpriseCode() == null) {
            accounts.insertEnterprise(id, code, operator.accountId(), UUID.randomUUID(), at);
        } else if (procurement.reactivate(id, code) != 1) {
            throw new OpsException(Refusal.CREDIT_CONFLICT);
        }
        grant(id, first, EnterpriseService.ADMIN, at);
        record(id, OpsOrganizationAction.PROCUREMENT_OPEN, "开通企业采购，首位采购管理员：" + login, operator, at);
        return new GrantResult(read(id), first.password());
    }

    @Transactional
    public GrantResult add(UUID id, AccountInput input, String role, Operator operator) {
        checkRole(role);
        String login = login(input);
        lockOrganization(id);
        UUID existingUser = procurement.lockAccountByLogin(login);
        requireOpen(lockProcurement(id));
        if (existingUser != null) {
            String current = accounts.findMemberRole(id, existingUser);
            if (role.equals(current)) return new GrantResult(read(id), null);
            if (current != null) throw new OpsException(Refusal.MEMBER_EXISTS);
        }
        OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC);
        Grantee member = resolve(input, login, existingUser, at);
        grant(id, member, role, at);
        record(id, OpsOrganizationAction.PROCUREMENT_MEMBER, "添加采购成员 " + login + "，角色：" + label(role), operator, at);
        return new GrantResult(read(id), member.password());
    }

    @Transactional
    public View changeRole(UUID id, UUID user, String role, Operator operator) {
        checkRole(role);
        lockOrganization(id);
        requireOpen(lockProcurement(id));
        String current = accounts.findMemberRole(id, user);
        if (current == null) throw new OnboardingException(OnboardingException.Error.NOT_FOUND);
        if (!current.equals(role)) {
            protectLastAdmin(id, current);
            OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC);
            accounts.updateMemberRole(id, user, role, at);
            record(id, OpsOrganizationAction.PROCUREMENT_MEMBER, "调整采购成员 " + user + " 为" + label(role), operator, at);
        }
        return read(id);
    }

    @Transactional
    public View remove(UUID id, UUID user, Operator operator) {
        lockOrganization(id);
        accounts.lockUser(user);
        requireOpen(lockProcurement(id));
        String current = accounts.findMemberRole(id, user);
        if (current != null) {
            protectLastAdmin(id, current);
            OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC);
            accounts.endMembership(id, user, "REMOVED", operator.accountId(), at);
            accounts.clearActingOrganization(id, user, at);
            record(id, OpsOrganizationAction.PROCUREMENT_MEMBER, "移除采购成员 " + user, operator, at);
        }
        return read(id);
    }

    @Transactional
    public View startOperating(UUID id, Operator operator) {
        lockOrganization(id);
        Subject subject = lockProcurement(id);
        if (subject.operating()) return read(id);
        var prior = organizations.findQualification(id);
        // 已审核的采购主体沿用资料和附件，经营审核重新确认；待审材料仍在原审核队列。
        if (prior != null && "APPROVED".equals(prior.status())) {
            onboarding.reopenMaterials(id, prior.version(), false, operator);
        }
        if (procurement.startOperating(id) != 1) throw new OpsException(Refusal.DISABLED);
        record(id, OpsOrganizationAction.OPERATING_OPEN, "申请开通经营，审核通过后可上架", operator,
                OffsetDateTime.now(ZoneOffset.UTC));
        return read(id);
    }

    private void lockOrganization(UUID id) {
        if (organizations.lockOrganization(id) == null) throw new OnboardingException(OnboardingException.Error.NOT_FOUND);
    }

    private Subject lockProcurement(UUID id) {
        // 同 App 邀请、退出、撤权使用同一把采购档行锁。
        accounts.lockEnterprise(id);
        Subject subject = procurement.subject(id);
        if (subject == null) throw new OnboardingException(OnboardingException.Error.NOT_FOUND);
        if (!subject.active()) throw new OpsException(Refusal.DISABLED);
        return subject;
    }

    private static String login(AccountInput input) {
        String login = input == null || input.loginName() == null ? "" : input.loginName().strip();
        // 平台已有登录名可长达 80 字；新建登录名沿用后台建号规则。
        if (login.isEmpty() || login.length() > 80 || login.chars().anyMatch(Character::isISOControl)
                || (input.createAccount() && !OrganizationOnboardingService.LOGIN_NAME.matcher(login).matches())) {
            throw new IllegalArgumentException("invalid login name");
        }
        return login;
    }

    private Grantee resolve(AccountInput input, String login, UUID existing, OffsetDateTime at) {
        if (!input.createAccount()) {
            if (existing == null) throw new OpsException(Refusal.ACCOUNT_MISSING);
            return new Grantee(existing, null);
        }
        if (existing != null) throw new OnboardingException(OnboardingException.Error.LOGIN_NAME_TAKEN);
        String name = input.displayName() == null ? "" : input.displayName().strip();
        if (name.isEmpty() || name.length() > OrganizationOnboardingService.MAX_DISPLAY_NAME
                || name.chars().anyMatch(Character::isISOControl)) throw new IllegalArgumentException("invalid display name");
        String password = onboarding.initialPassword();
        // 默认个人归属，采购成员关系不授予工作台员工身份。
        UUID personalId = accounts.insertEnterpriseOrganization(PersonalCustomerOrganization.CODE_PREFIX + UUID.randomUUID(),
                "个人客户 " + name, null, at);
        UUID user = organizations.insertAccount(login, name, hasher.hash(password), personalId, at);
        if (user == null) throw new OnboardingException(OnboardingException.Error.LOGIN_NAME_TAKEN);
        organizations.insertMember(personalId, user, at);
        return new Grantee(user, password);
    }

    private void grant(UUID id, Grantee member, String role, OffsetDateTime at) {
        if (accounts.countMyMemberships(member.id()) >= EnterpriseService.MAX_ENTERPRISES_PER_ACCOUNT) {
            throw new AccountException(AccountException.Error.ENTERPRISE_LIMIT);
        }
        if (accounts.countMembers(id, null) >= EnterpriseService.MAX_MEMBERS) {
            throw new AccountException(AccountException.Error.ENTERPRISE_MEMBER_LIMIT);
        }
        if (!accounts.hasCustomerRole(member.id())) {
            if (organizations.grantRole(member.id(), "CUSTOMER", null) != 1) {
                throw new OnboardingException(OnboardingException.Error.ROLE_NOT_GRANTABLE);
            }
            if (member.password() == null) organizations.bumpTokenVersion(member.id(), at);
        }
        accounts.insertEnterpriseMember(id, member.id(), role, at);
    }

    private void protectLastAdmin(UUID id, String current) {
        if (EnterpriseService.ADMIN.equals(current) && accounts.countMembers(id, EnterpriseService.ADMIN) <= 1) {
            throw new AccountException(AccountException.Error.ENTERPRISE_LAST_ADMIN);
        }
    }

    private void record(UUID id, OpsOrganizationAction action, String detail, Operator operator, OffsetDateTime at) {
        organizations.insertOperation(id, action.name(), detail, operator.accountId(), operator.displayName(), at);
    }

    private static void requireOpen(Subject subject) {
        if (!subject.enabled()) throw new OpsException(Refusal.NOT_OPEN);
    }

    private static void checkRole(String role) {
        if (!EnterpriseService.ADMIN.equals(role) && !EnterpriseService.MEMBER.equals(role)) {
            throw new IllegalArgumentException("invalid procurement role");
        }
    }

    private static String label(String role) {
        return EnterpriseService.ADMIN.equals(role) ? "管理员" : "普通成员";
    }

    private static boolean differs(String known, String supplied) {
        return known != null && !known.isBlank() && !known.equals(supplied);
    }
}
