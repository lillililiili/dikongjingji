package com.lowaltitude.inspection.identity.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OnboardingException.Error;
import com.lowaltitude.inspection.identity.infrastructure.persistence.OrganizationOnboardingMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.SupportAccountMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.SupportAccountMapper.Account;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class SupportAccountService {
    private final OrganizationOnboardingMapper accounts;
    private final SupportAccountMapper managed;
    private final OnboardingPorts.PasswordHasher hasher;
    private final SignupRequestSignature signatures;
    private final Clock clock;

    public SupportAccountService(OrganizationOnboardingMapper accounts, SupportAccountMapper managed,
                                 OnboardingPorts.PasswordHasher hasher, Clock clock,
                                 @Value("${INSPECTION_DATA_ENCRYPTION_BASE64_KEY}") String dataKey) {
        this.accounts = accounts;
        this.managed = managed;
        this.hasher = hasher;
        this.clock = clock;
        this.signatures = new SignupRequestSignature(dataKey, "identity.support-account.v1");
    }

    public record Page(int page, int size, long total, boolean hasMore, List<Account> items) { }
    public record Created(UUID accountId) { }

    public Page list(UUID actor, int page, int size) {
        UUID org = organization(actor);
        if (page < 1 || size < 1 || size > 100) throw new IllegalArgumentException("invalid page");
        long offset = (page - 1L) * size;
        long total = managed.count(org);
        return new Page(page, size, total, offset + size < total, managed.list(org, offset, size));
    }

    @Transactional
    public Created create(UUID actor, UUID key, String loginName, String displayName, String password) {
        UUID org = organization(actor);
        String login = loginName == null ? "" : loginName.strip();
        String name = displayName == null ? "" : displayName.strip();
        if (!OrganizationOnboardingService.LOGIN_NAME.matcher(login).matches() || name.isEmpty()
                || name.length() > OrganizationOnboardingService.MAX_DISPLAY_NAME
                || PlatformOperatorBootstrapService.passwordProblem(password, login).isPresent()) {
            throw new IllegalArgumentException("invalid support account");
        }
        String signature = signatures.sign(key, actor.toString(), org.toString(), login, name, password);
        accounts.lockSignupKey(key);
        var receipt = managed.receipt(actor, key);
        if (receipt != null) {
            if (!receipt.requestSignature().equals(signature)) throw new OnboardingException(Error.IDEMPOTENCY_CONFLICT);
            return new Created(receipt.userId());
        }
        OffsetDateTime now = OffsetDateTime.now(clock);
        UUID user = accounts.insertAccount(login, name, hasher.hash(password), org, now);
        if (user == null) throw new OnboardingException(Error.LOGIN_NAME_TAKEN);
        accounts.insertMember(org, user, now);
        if (accounts.grantRole(user, "PLATFORM_SUPPORT", null) != 1) {
            throw new IllegalStateException("active PLATFORM_SUPPORT role required");
        }
        managed.register(user, org, actor, key, signature);
        managed.audit(actor, "SUPPORT_ACCOUNT_CREATE", user, org, key.toString());
        return new Created(user);
    }

    @Transactional
    public void disable(UUID actor, UUID user, UUID requestId) {
        UUID org = organization(actor);
        if (actor.equals(user)) throw new OnboardingException(Error.NOT_FOUND);
        String status = managed.lockStatus(org, user);
        if (status == null) throw new OnboardingException(Error.NOT_FOUND);
        if ("DISABLED".equals(status)) return;
        managed.disable(user);
        managed.audit(actor, "SUPPORT_ACCOUNT_DISABLE", user, org, requestId.toString());
    }

    private UUID organization(UUID actor) {
        UUID org = managed.operatorOrganization(actor);
        if (org == null) throw new InactiveOperator();
        return org;
    }

    public static final class InactiveOperator extends RuntimeException { }
}
