package com.lowaltitude.inspection.bootstrap.security;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.application.OrganizationOnboardingService;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.context.annotation.RequestScope;

/** 每个请求按已验证的账号、所属机构和当前有效岗位查一次，令牌中的机构操作员不能代替业务授权。 */
@Component
@RequestScope
public class WorkbenchAccess {
    private final List<String> enabled;

    public WorkbenchAccess(ObjectProvider<OrganizationOnboardingService> services) {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        var principal = auth == null ? null : auth.getPrincipal();
        UUID user = null;
        UUID org = null;
        if (principal instanceof CurrentSubject subject && subject.roles().contains("PROVIDER_OPERATOR")) {
            user = subject.subjectId();
            org = subject.organizationId();
        } else if (principal instanceof Jwt jwt) {
            List<String> roles = jwt.getClaimAsStringList("roles");
            if (roles != null && roles.contains("PROVIDER_OPERATOR") && jwt.hasClaim("organizationId")) {
                user = UUID.fromString(jwt.getClaimAsString("subjectId"));
                org = UUID.fromString(jwt.getClaimAsString("organizationId"));
            }
        }
        var service = org == null ? null : services.getIfAvailable();
        enabled = service == null ? List.of() : List.copyOf(service.effectiveBusinesses(user, org));
    }

    public List<String> enabled() { return enabled; }
    public boolean has(String kind) { return enabled.contains(kind); }

    public void require(boolean allowed) {
        if (!allowed) throw new AccessDeniedException("business identity is not enabled");
    }
}
