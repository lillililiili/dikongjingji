package com.lowaltitude.inspection.identity.application;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Consumer;

import com.lowaltitude.inspection.identity.application.ProviderStaffException.Error;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProviderStaffMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProviderStaffMapper.CommandRecord;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProviderStaffMapper.StaffRow;
import org.springframework.transaction.annotation.Transactional;

/**
 * 商家 / 服务商工作台「员工账号管理」（契约 contracts/openapi-provider-staff.yaml 1.0.0，迁移 V023）。
 *
 * <ul>
 *   <li>仅在用经营机构（PROVIDER）的在用机构管理员（PROVIDER_ADMIN）可调用；普通员工返回 403。</li>
 *   <li>写操作先锁机构行（FOR NO KEY UPDATE），串行校验“最多 50 名未移除员工”与“至少保留 1 名在用管理员”。</li>
 *   <li>普通员工授 PROVIDER_OPERATOR；机构管理员同时授 PROVIDER_OPERATOR + PROVIDER_ADMIN。</li>
 *   <li>停用、重置密码、软删除与角色变更立即递增 token_version；停用与软删除吊销刷新令牌与活跃在线会话。</li>
 * </ul>
 */
public class ProviderStaffService {

    public static final int MAX_STAFF = 50;
    public static final int MAX_DISPLAY_NAME = 40;
    private static final String PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

    public enum StaffRole {
        ADMIN,
        STAFF
    }

    public enum StaffStatus {
        ACTIVE,
        DISABLED
    }

    private final ProviderStaffMapper mapper;
    private final OnboardingPorts.PasswordHasher hasher;
    private final Consumer<UUID> onSessionRevoked;
    private final Clock clock;
    private final SecureRandom random;

    public ProviderStaffService(
            ProviderStaffMapper mapper,
            OnboardingPorts.PasswordHasher hasher,
            Consumer<UUID> onSessionRevoked,
            Clock clock
    ) {
        this(mapper, hasher, onSessionRevoked, clock, new SecureRandom());
    }

    ProviderStaffService(
            ProviderStaffMapper mapper,
            OnboardingPorts.PasswordHasher hasher,
            Consumer<UUID> onSessionRevoked,
            Clock clock,
            SecureRandom random
    ) {
        this.mapper = mapper;
        this.hasher = hasher;
        this.onSessionRevoked = onSessionRevoked == null ? ignored -> { } : onSessionRevoked;
        this.clock = clock;
        this.random = random;
    }

    @Transactional(readOnly = true)
    public StaffListView list(UUID organizationId, UUID actorId) {
        requireActiveAdmin(organizationId, actorId, false);
        List<StaffView> items = mapper.listStaff(organizationId).stream()
                .map(row -> toView(row, actorId))
                .toList();
        return new StaffListView(MAX_STAFF, items);
    }

    @Transactional
    public StaffCreatedView create(UUID organizationId, UUID actorId, UUID idempotencyKey,
                                   String rawLoginName, String rawDisplayName, String rawRole) {
        if (idempotencyKey == null) {
            throw new IllegalArgumentException("idempotency key is required");
        }
        String loginName = rawLoginName == null ? "" : rawLoginName.strip();
        if (!OrganizationOnboardingService.LOGIN_NAME.matcher(loginName).matches()) {
            throw new IllegalArgumentException("login name is invalid");
        }
        String displayName = text(rawDisplayName, MAX_DISPLAY_NAME, "display name");
        StaffRole role = parse(StaffRole.class, rawRole, "role");
        String actorName = requireActiveAdmin(organizationId, actorId, true);

        String hash = commandHash("CREATE", organizationId, loginName, displayName, role.name());
        CommandRecord prior = mapper.findCommand(actorId, idempotencyKey);
        if (prior != null) {
            if (!prior.commandHash().equals(hash)) {
                throw new ProviderStaffException(Error.IDEMPOTENCY_CONFLICT);
            }
            StaffRow existing = mapper.lockStaff(organizationId, prior.resourceId());
            if (existing == null) {
                throw new ProviderStaffException(Error.NOT_FOUND);
            }
            return new StaffCreatedView(toView(existing, actorId), null);
        }

        if (mapper.countActiveAndDisabledStaff(organizationId) >= MAX_STAFF) {
            throw new ProviderStaffException(Error.LIMIT_EXCEEDED);
        }

        OffsetDateTime at = now();
        String password = initialPassword();
        UUID userId = mapper.insertStaffUser(loginName, displayName, hasher.hash(password), organizationId, at);
        if (userId == null) {
            throw new ProviderStaffException(Error.LOGIN_NAME_TAKEN);
        }
        mapper.insertStaffMember(organizationId, userId, at);
        mapper.grantOrganizationRole(userId, "PROVIDER_OPERATOR", organizationId);
        if (role == StaffRole.ADMIN) {
            mapper.grantOrganizationRole(userId, "PROVIDER_ADMIN", organizationId);
        }
        mapper.insertCommand(actorId, idempotencyKey, hash, userId, at);
        mapper.insertOperation(organizationId, "STAFF_CREATE",
                "工作台新建员工 " + loginName + "（" + displayName + "），岗位：" + roleLabel(role),
                actorId, actorName, at);

        StaffRow created = mapper.lockStaff(organizationId, userId);
        return new StaffCreatedView(toView(created, actorId), password);
    }

    @Transactional
    public StaffView update(UUID organizationId, UUID actorId, UUID targetUserId,
                            UUID idempotencyKey, int expectedVersion,
                            String rawDisplayName, String rawRole) {
        if (idempotencyKey == null || targetUserId == null || expectedVersion < 0) {
            throw new IllegalArgumentException("update arguments are invalid");
        }
        String displayName = text(rawDisplayName, MAX_DISPLAY_NAME, "display name");
        StaffRole wantedRole = parse(StaffRole.class, rawRole, "role");
        String actorName = requireActiveAdmin(organizationId, actorId, true);

        String hash = commandHash("EDIT", organizationId, targetUserId, expectedVersion, displayName, wantedRole.name());
        CommandRecord prior = mapper.findCommand(actorId, idempotencyKey);
        if (prior != null) {
            if (!prior.commandHash().equals(hash)) {
                throw new ProviderStaffException(Error.IDEMPOTENCY_CONFLICT);
            }
            StaffRow current = mapper.lockStaff(organizationId, targetUserId);
            if (current == null) {
                throw new ProviderStaffException(Error.NOT_FOUND);
            }
            return toView(current, actorId);
        }

        StaffRow current = mapper.lockStaff(organizationId, targetUserId);
        if (current == null) {
            throw new ProviderStaffException(Error.NOT_FOUND);
        }
        if (current.version() != expectedVersion) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }

        boolean roleChanged = !wantedRole.name().equals(current.role());
        if (roleChanged && "ADMIN".equals(current.role()) && "ACTIVE".equals(current.status())
                && mapper.countOtherActiveAdmins(organizationId, targetUserId) == 0) {
            throw new ProviderStaffException(Error.LAST_ADMIN);
        }

        OffsetDateTime at = now();
        if (mapper.bumpMemberVersion(organizationId, targetUserId, expectedVersion, at) != 1) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }
        if (roleChanged) {
            if (wantedRole == StaffRole.ADMIN) {
                mapper.grantOrganizationRole(targetUserId, "PROVIDER_OPERATOR", organizationId);
                mapper.grantOrganizationRole(targetUserId, "PROVIDER_ADMIN", organizationId);
            } else {
                mapper.revokeOrganizationRole(targetUserId, "PROVIDER_ADMIN", organizationId);
            }
        }
        mapper.updateUserDisplayName(targetUserId, displayName, roleChanged, at);
        mapper.insertCommand(actorId, idempotencyKey, hash, targetUserId, at);
        mapper.insertOperation(organizationId, "STAFF_EDIT",
                "工作台修改员工 " + current.loginName() + "：姓名“" + displayName + "”，岗位：" + roleLabel(wantedRole)
                        + (roleChanged ? "（需重新登录）" : ""),
                actorId, actorName, at);

        return toView(mapper.lockStaff(organizationId, targetUserId), actorId);
    }

    @Transactional
    public StaffView changeStatus(UUID organizationId, UUID actorId, UUID targetUserId,
                                  UUID idempotencyKey, int expectedVersion, String rawStatus) {
        if (idempotencyKey == null || targetUserId == null || expectedVersion < 0) {
            throw new IllegalArgumentException("status arguments are invalid");
        }
        StaffStatus wantedStatus = parse(StaffStatus.class, rawStatus, "status");
        String actorName = requireActiveAdmin(organizationId, actorId, true);

        String hash = commandHash("STATUS", organizationId, targetUserId, expectedVersion, wantedStatus.name());
        CommandRecord prior = mapper.findCommand(actorId, idempotencyKey);
        if (prior != null) {
            if (!prior.commandHash().equals(hash)) {
                throw new ProviderStaffException(Error.IDEMPOTENCY_CONFLICT);
            }
            StaffRow current = mapper.lockStaff(organizationId, targetUserId);
            if (current == null) {
                throw new ProviderStaffException(Error.NOT_FOUND);
            }
            return toView(current, actorId);
        }

        StaffRow current = mapper.lockStaff(organizationId, targetUserId);
        if (current == null) {
            throw new ProviderStaffException(Error.NOT_FOUND);
        }
        if (current.version() != expectedVersion) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }
        if (wantedStatus == StaffStatus.DISABLED) {
            if (actorId.equals(targetUserId)) {
                throw new ProviderStaffException(Error.CANNOT_DISABLE_SELF);
            }
            if ("ADMIN".equals(current.role()) && "ACTIVE".equals(current.status())
                    && mapper.countOtherActiveAdmins(organizationId, targetUserId) == 0) {
                throw new ProviderStaffException(Error.LAST_ADMIN);
            }
        }

        OffsetDateTime at = now();
        if (mapper.updateMemberStatus(organizationId, targetUserId, wantedStatus.name(), expectedVersion, at) != 1) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }
        mapper.updateUserStatus(targetUserId, wantedStatus.name(), at);
        if (wantedStatus == StaffStatus.DISABLED) {
            revokeSessions(targetUserId, at);
        } else {
            mapper.grantOrganizationRole(targetUserId, "PROVIDER_OPERATOR", organizationId);
        }
        mapper.insertCommand(actorId, idempotencyKey, hash, targetUserId, at);
        mapper.insertOperation(organizationId, "STAFF_STATUS",
                "工作台" + (wantedStatus == StaffStatus.DISABLED ? "停用" : "启用") + "员工 "
                        + current.loginName() + "（" + current.displayName() + "）",
                actorId, actorName, at);

        return toView(mapper.lockStaff(organizationId, targetUserId), actorId);
    }

    @Transactional
    public StaffCreatedView resetPassword(UUID organizationId, UUID actorId, UUID targetUserId,
                                          UUID idempotencyKey, int expectedVersion) {
        if (idempotencyKey == null || targetUserId == null || expectedVersion < 0) {
            throw new IllegalArgumentException("reset arguments are invalid");
        }
        String actorName = requireActiveAdmin(organizationId, actorId, true);

        String hash = commandHash("RESET_PASSWORD", organizationId, targetUserId, expectedVersion);
        CommandRecord prior = mapper.findCommand(actorId, idempotencyKey);
        if (prior != null) {
            if (!prior.commandHash().equals(hash)) {
                throw new ProviderStaffException(Error.IDEMPOTENCY_CONFLICT);
            }
            StaffRow current = mapper.lockStaff(organizationId, targetUserId);
            if (current == null) {
                throw new ProviderStaffException(Error.NOT_FOUND);
            }
            return new StaffCreatedView(toView(current, actorId), null);
        }

        StaffRow current = mapper.lockStaff(organizationId, targetUserId);
        if (current == null) {
            throw new ProviderStaffException(Error.NOT_FOUND);
        }
        if (current.version() != expectedVersion) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }
        if (!"ACTIVE".equals(current.status())) {
            throw new ProviderStaffException(Error.NOT_ACTIVE);
        }

        OffsetDateTime at = now();
        if (mapper.bumpMemberVersion(organizationId, targetUserId, expectedVersion, at) != 1) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }
        String password = initialPassword();
        mapper.updateUserPassword(targetUserId, hasher.hash(password), at);
        revokeSessions(targetUserId, at);
        mapper.insertCommand(actorId, idempotencyKey, hash, targetUserId, at);
        mapper.insertOperation(organizationId, "STAFF_PASSWORD_RESET",
                "工作台重置员工口令：" + current.loginName() + "（" + current.displayName() + "）",
                actorId, actorName, at);

        return new StaffCreatedView(toView(mapper.lockStaff(organizationId, targetUserId), actorId), password);
    }

    @Transactional
    public void delete(UUID organizationId, UUID actorId, UUID targetUserId,
                       UUID idempotencyKey, int expectedVersion) {
        if (idempotencyKey == null || targetUserId == null || expectedVersion < 0) {
            throw new IllegalArgumentException("delete arguments are invalid");
        }
        String actorName = requireActiveAdmin(organizationId, actorId, true);
        if (actorId.equals(targetUserId)) {
            throw new ProviderStaffException(Error.CANNOT_DELETE_SELF);
        }

        String hash = commandHash("DELETE", organizationId, targetUserId, expectedVersion);
        CommandRecord prior = mapper.findCommand(actorId, idempotencyKey);
        if (prior != null) {
            if (!prior.commandHash().equals(hash)) {
                throw new ProviderStaffException(Error.IDEMPOTENCY_CONFLICT);
            }
            return;
        }

        StaffRow current = mapper.lockStaff(organizationId, targetUserId);
        if (current == null) {
            throw new ProviderStaffException(Error.NOT_FOUND);
        }
        if (current.version() != expectedVersion) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }
        if (!"DISABLED".equals(current.status())) {
            throw new ProviderStaffException(Error.MUST_DISABLE_FIRST);
        }

        OffsetDateTime at = now();
        if (mapper.softDeleteMember(organizationId, targetUserId, expectedVersion, at) != 1) {
            throw new ProviderStaffException(Error.VERSION_CONFLICT);
        }
        mapper.releaseDeletedUserLoginName(targetUserId, at);
        revokeSessions(targetUserId, at);
        mapper.insertCommand(actorId, idempotencyKey, hash, targetUserId, at);
        mapper.insertOperation(organizationId, "STAFF_DELETE",
                "工作台软删除已停用员工 " + current.loginName() + "（" + current.displayName() + "）",
                actorId, actorName, at);
    }

    /** 校验当前登录人是有效经营机构的在用机构管理员（可选择先锁机构行）。 */
    public String requireActiveAdmin(UUID organizationId, UUID actorId, boolean lockOrganization) {
        if (organizationId == null || actorId == null) {
            throw new ProviderStaffException(Error.FORBIDDEN);
        }
        if (lockOrganization && mapper.lockActiveProviderOrganization(organizationId) == null) {
            throw new ProviderStaffException(Error.FORBIDDEN);
        }
        String displayName = mapper.findActiveAdminDisplayName(organizationId, actorId);
        if (displayName == null) {
            throw new ProviderStaffException(Error.FORBIDDEN);
        }
        return displayName;
    }

    private void revokeSessions(UUID userId, OffsetDateTime at) {
        mapper.revokeRefreshTokens(userId, at);
        mapper.revokeLoginSessions(userId, at);
        onSessionRevoked.accept(userId);
    }

    private static StaffView toView(StaffRow row, UUID actorId) {
        return new StaffView(
                row.userId(),
                row.loginName(),
                row.displayName(),
                StaffRole.valueOf(row.role()),
                StaffStatus.valueOf(row.status()),
                row.userId().equals(actorId),
                row.version(),
                row.createdAt());
    }

    private String initialPassword() {
        while (true) {
            StringBuilder password = new StringBuilder(OrganizationOnboardingService.INITIAL_PASSWORD_LENGTH);
            for (int i = 0; i < OrganizationOnboardingService.INITIAL_PASSWORD_LENGTH; i++) {
                password.append(PASSWORD_ALPHABET.charAt(random.nextInt(PASSWORD_ALPHABET.length())));
            }
            String value = password.toString();
            if (value.chars().anyMatch(Character::isUpperCase)
                    && value.chars().anyMatch(Character::isLowerCase)
                    && value.chars().anyMatch(Character::isDigit)) {
                return value;
            }
        }
    }

    private static String roleLabel(StaffRole role) {
        return role == StaffRole.ADMIN ? "机构管理员" : "普通员工";
    }

    private static String text(String value, int max, String what) {
        String trimmed = value == null ? "" : value.strip();
        if (trimmed.isEmpty() || trimmed.codePointCount(0, trimmed.length()) > max
                || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException(what + " is invalid");
        }
        return trimmed;
    }

    private static <E extends Enum<E>> E parse(Class<E> type, String code, String what) {
        if (code == null || code.isBlank()) {
            throw new IllegalArgumentException(what + " is required");
        }
        try {
            return Enum.valueOf(type, code.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException unknown) {
            throw new IllegalArgumentException(what + " is invalid", unknown);
        }
    }

    private static String commandHash(Object... parts) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            for (Object part : parts) {
                digest.update(String.valueOf(part).getBytes(StandardCharsets.UTF_8));
                digest.update((byte) 0x1F);
            }
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    public record StaffView(
            UUID userId,
            String loginName,
            String displayName,
            StaffRole role,
            StaffStatus status,
            boolean self,
            int version,
            OffsetDateTime createdAt
    ) {
    }

    public record StaffListView(int maxStaff, List<StaffView> items) {
    }

    public record StaffCreatedView(StaffView staff, String initialPassword) {
    }
}
