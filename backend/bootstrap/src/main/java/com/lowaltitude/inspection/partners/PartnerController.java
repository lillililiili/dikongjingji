package com.lowaltitude.inspection.partners;

import static com.lowaltitude.inspection.partners.Partner.*;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.OpsActors;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class PartnerController {
    private final JdbcTemplate db;
    private final OpsActors actors;
    private final PartnerResources resources;
    private final PartnerRequests requests;
    private final PartnerReader reader;
    private final boolean enabled;

    PartnerController(JdbcTemplate db, OpsActors actors, PartnerResources resources, PartnerRequests requests,
                      PartnerReader reader, @Value("${partners.enabled:false}") boolean enabled) {
        this.db = db;
        this.actors = actors;
        this.resources = resources;
        this.requests = requests;
        this.reader = reader;
        this.enabled = enabled;
    }

    @ModelAttribute
    void guard(HttpServletResponse response) {
        response.setHeader("Cache-Control","private, no-store");
        if (!enabled) throw Partner.Error.CLOSED.failure();
    }

    @GetMapping("/api/v1/partners/home")
    Home home(@RequestParam(defaultValue="") String cityCode) {
        return resources.home(cityCode);
    }

    @GetMapping("/api/v1/partners/mine")
    Mine mine(Authentication auth, @RequestParam(defaultValue="1") int page, @RequestParam(required=false) UUID focus) {
        return reader.mine(customer(auth),focus,page);
    }

    @PostMapping("/api/v1/partners/apply")
    Receipt apply(Authentication auth, @RequestBody Apply body) {
        return requests.apply(customer(auth),body);
    }

    @PostMapping("/api/v1/partners/supplement")
    Receipt supplement(Authentication auth, @RequestBody Supplement body) {
        return requests.supplement(customer(auth),body);
    }

    @GetMapping("/api/v1/ops/partners/resources")
    List<Resource> resources(Authentication auth) {
        operator(auth);
        return resources.list();
    }

    @PostMapping("/api/v1/ops/partners/resources")
    Receipt save(Authentication auth, @RequestBody Save body) {
        return resources.save(operator(auth).accountId(),body);
    }

    @PostMapping("/api/v1/ops/partners/requests/query")
    Queue search(Authentication auth, @RequestBody Search body) {
        operator(auth);
        return reader.search(body);
    }

    @GetMapping("/api/v1/ops/partners/requests/{id}")
    Lead detail(Authentication auth, @PathVariable UUID id) {
        operator(auth);
        return reader.detail(id);
    }

    @PostMapping("/api/v1/ops/partners/follow")
    Receipt follow(Authentication auth, @RequestBody Follow body) {
        return requests.follow(operator(auth),body);
    }

    private OpsActor operator(Authentication auth) {
        OpsActor actor=actors.operator(auth);
        active(actor.accountId(),"PLATFORM_OPERATOR");
        return actor;
    }

    private UUID customer(Authentication auth) {
        if (auth == null || !auth.isAuthenticated()) throw denied();
        UUID id;
        if (auth.getPrincipal() instanceof CurrentSubject subject && subject.roles().contains("CUSTOMER")) {
            id=subject.subjectId();
        } else if (auth.getPrincipal() instanceof Jwt jwt && jwt.getClaimAsStringList("roles").contains("CUSTOMER")) {
            id=UUID.fromString(jwt.getClaimAsString("subjectId"));
        } else throw denied();
        active(id,"CUSTOMER");
        return id;
    }

    // 不接受请求指定代理人，也不沿用圈内的关联授权。角色撤回后不再允许打开联系资料。
    private void active(UUID id, String role) {
        if (db.query("""
                SELECT 1 FROM identity_user u JOIN identity_user_role ur ON ur.user_id=u.id
                JOIN identity_role r ON r.id=ur.role_id
                WHERE u.id=? AND u.status='ACTIVE' AND r.role_code=? AND r.status='ACTIVE'
                  AND r.scope_type='GLOBAL' AND ur.organization_id IS NULL AND ur.valid_from<=statement_timestamp()
                  AND (ur.valid_until IS NULL OR ur.valid_until>statement_timestamp())
                """,(row,n) -> true,id,role).isEmpty()) throw denied();
    }

    private AccessDeniedException denied() { return new AccessDeniedException("partner role required"); }
}
