package com.lowaltitude.inspection.demand.application;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.CircleInvitations;
import com.lowaltitude.inspection.crew.CrewNotifications;
import com.lowaltitude.inspection.identity.domain.AccountStatePort;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 圈内来源只影响发起和接单范围，需求校验、机构采购快照、幂等、报价期限仍由原域处理。 */
@RestController
@RequestMapping("/api/v1/crew")
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class CrewDemandController {
    private final CircleInvitations sources;
    private final DemandService demands;
    private final AccountStatePort accounts;
    private final JdbcTemplate db;
    private final CrewNotifications notices;

    CrewDemandController(CircleInvitations sources, DemandService demands, AccountStatePort accounts,
                         JdbcTemplate db, CrewNotifications notices) {
        this.sources = sources;
        this.demands = demands;
        this.accounts = accounts;
        this.db = db;
        this.notices = notices;
    }

    record Request(UUID userId, UUID postId, Integer requested, DemandController.CreateDemandRequest demand) {}

    // 公开比选没有主飞手安排。人数随需求备注一同进入原报价视图、历史和幂等摘要。
    static String note(boolean invite, int count, String original) {
        if (invite) return original;
        String team = "期望作业人数 " + count + " 人";
        return original == null || original.isBlank() ? team : team + "\n" + original.strip();
    }

    @GetMapping("/options")
    CircleInvitations.Options options(Authentication auth,
            @RequestHeader(value="X-Circle-Identity", required=false) String kind,
            @RequestHeader(value="X-Circle-Grant", required=false) String grant,
            @RequestParam(required=false) UUID userId, @RequestParam(required=false) UUID postId) {
        return sources.source(auth,kind,grant,userId,postId,false).options();
    }

    @PostMapping("/create")
    @Transactional
    public ResponseEntity<DemandView> create(Authentication auth,
            @RequestHeader(value="X-Circle-Identity", required=false) String kind,
            @RequestHeader(value="X-Circle-Grant", required=false) String grant,
            @RequestHeader("Idempotency-Key") UUID key, @RequestBody Request request) {
        var person = DemandSubjects.customer(auth);
        if (request.demand() == null) throw new IllegalArgumentException("demand");
        var form = request.demand();
        int count = request.requested() == null ? 1 : request.requested();
        if (count < 1 || count > 20 || form.type() == null || form.sourceServiceId() != null)
            throw new IllegalArgumentException("invitation details");
        String method = switch (form.type()) {
            case "INSPECTION" -> "UAV";
            case "AERIAL" -> "UAV_AERIAL";
            case "SURVEY" -> "UAV_SURVEY";
            default -> throw new IllegalArgumentException("flight task required");
        };
        if (form.serviceMethod() != null && !method.equals(form.serviceMethod())) throw new IllegalArgumentException("serviceMethod");
        var source = sources.source(auth,kind,grant,request.userId(),request.postId(),true);
        boolean invite = source.pilot() != null;
        var draft = new DemandDraft(form.type(), form.cityCode(), form.address(), form.scope(), form.dueDate(),
                form.budgetMinMinor(), form.budgetMaxMinor(), form.deliverables(),
                note(invite, count, form.note()), invite ? "INVITE" : "MATCH",
                invite ? List.of(source.provider()) : List.of(), form.longitude(), form.latitude(), null, false, method);
        var result = demands.create(person.subjectId(), DemandController.publisher(person,accounts), key,draft,true);
        UUID id = result.demand().demandId();
        if (result.created()) {
            db.update("UPDATE demand SET circle_post_id=?, circle_pilot_profile_id=? WHERE id=?", request.postId(), request.userId(), id);
            if (invite) {
                db.update("INSERT INTO demand_crew(demand_id,provider_id,pilot_id,requested) VALUES (?,?,?,?)",
                        id,source.provider(),source.pilot(),count);
                notices.created(id);
            }
        } else if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM demand d LEFT JOIN demand_crew c ON c.demand_id=d.id AND c.task_id IS NULL
                    WHERE d.id=? AND d.circle_post_id IS NOT DISTINCT FROM ?::uuid
                      AND d.circle_pilot_profile_id IS NOT DISTINCT FROM ?::uuid
                      AND (d.circle_pilot_profile_id IS NULL OR c.requested=?))
                """,Boolean.class,id,request.postId(),request.userId(),count))) {
            throw new DemandException(DemandException.Error.IDEMPOTENCY_CONFLICT);
        }
        return ResponseEntity.status(result.created() ? 201 : 200)
                .eTag(Integer.toString(result.demand().version())).body(result.demand());
    }
}
