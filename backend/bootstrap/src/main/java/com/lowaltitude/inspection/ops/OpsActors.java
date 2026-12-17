package com.lowaltitude.inspection.ops;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.identity.domain.IdentityProfile;
import com.lowaltitude.inspection.identity.domain.IdentityProfilePort;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

/**
 * 运营端（/api/v1/ops/…，S3-1）的“谁在操作”。所有 ops 控制器都从这里取操作人，不自己解析令牌：
 * <ul>
 *   <li>{@link #operator} 平台运营（PLATFORM_OPERATOR）：城市开通、机构入驻与资质审核，以后的商品、活动、场馆、内容等运营页。</li>
 *   <li>{@link #support} 平台客服（PLATFORM_SUPPORT）：反馈与举报处理。</li>
 *   <li>{@link #staff} 两者之一：订单查询、用户查询。</li>
 * </ul>
 * 角色不对时抛 AccessDeniedException，由全局异常处理给 403 COMMON_FORBIDDEN。安全配置对 /api/v1/ops/** 另外要求
 * 这两个角色之一（SecurityConfiguration），这里再按具体接口收紧。操作人的显示名写进各模块的操作记录（留痕）。
 */
@Component
public class OpsActors {

    private final IdentityProfilePort profiles;

    public OpsActors(IdentityProfilePort profiles) {
        this.profiles = profiles;
    }

    /** 平台运营。 */
    public OpsActor operator(Authentication authentication) {
        return require(authentication, OpsRoles.PLATFORM_OPERATOR);
    }

    /** 平台客服。 */
    public OpsActor support(Authentication authentication) {
        return require(authentication, OpsRoles.PLATFORM_SUPPORT);
    }

    /** 平台运营或平台客服都可以（订单查询、用户查询）。 */
    public OpsActor staff(Authentication authentication) {
        return require(authentication, OpsRoles.PLATFORM_OPERATOR, OpsRoles.PLATFORM_SUPPORT);
    }

    public boolean isPlatformOperator(Authentication authentication) {
        return subject(authentication).roles().contains(OpsRoles.PLATFORM_OPERATOR);
    }

    public boolean isPlatformSupport(Authentication authentication) {
        return subject(authentication).roles().contains(OpsRoles.PLATFORM_SUPPORT);
    }

    /** 机构工作台操作员（PROVIDER_OPERATOR，必须隶属具体机构且账号在用）。 */
    public ProviderActor provider(Authentication authentication) {
        Subject subject = subject(authentication);
        if (!subject.roles().contains("PROVIDER_OPERATOR") || subject.organizationId() == null) {
            throw new AccessDeniedException("provider route needs PROVIDER_OPERATOR with an organization");
        }
        String name = profiles.findProfile(subject.id())
                .map(IdentityProfile::displayName)
                .filter(displayName -> !displayName.isBlank())
                .orElseThrow(() -> new AccessDeniedException("operator account is not active"));
        return new ProviderActor(subject.id(), subject.organizationId(), name);
    }

    private OpsActor require(Authentication authentication, String... roles) {
        Subject subject = subject(authentication);
        if (java.util.Arrays.stream(roles).noneMatch(subject.roles()::contains)) {
            throw new AccessDeniedException("ops route needs one of " + String.join(", ", roles));
        }
        // 账号还在用时取它的显示名；令牌有效但账号已经停用时按没有权限处理。
        String name = profiles.findProfile(subject.id())
                .map(IdentityProfile::displayName)
                .filter(displayName -> !displayName.isBlank())
                .orElseThrow(() -> new AccessDeniedException("operator account is not active"));
        return new OpsActor(subject.id(), name);
    }

    private static Subject subject(Authentication authentication) {
        Object principal = authentication == null ? null : authentication.getPrincipal();
        if (principal instanceof CurrentSubject current) {
            return new Subject(current.subjectId(), current.organizationId(), current.roles());
        }
        if (principal instanceof Jwt jwt) {
            try {
                List<String> roles = jwt.getClaimAsStringList("roles");
                String org = jwt.getClaimAsString("organizationId");
                UUID orgId = org == null || org.isBlank() ? null : UUID.fromString(org);
                return new Subject(UUID.fromString(jwt.getClaimAsString("subjectId")), orgId,
                        roles == null ? Set.of() : Set.copyOf(roles));
            } catch (RuntimeException invalidClaim) {
                throw new AccessDeniedException("authenticated subject is invalid", invalidClaim);
            }
        }
        throw new AccessDeniedException("authenticated subject is invalid");
    }

    private record Subject(UUID id, UUID organizationId, Set<String> roles) {
    }
}
