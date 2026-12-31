package com.lowaltitude.inspection.crew;

import static com.lowaltitude.inspection.crew.CrewModel.*;

import java.util.UUID;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/crew")
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
class CrewController {
    private static final String IDENTITY = "X-Circle-Identity";
    private static final String GRANT = "X-Circle-Grant";
    private final CrewAccess access;
    private final CrewReader reader;
    private final CrewService service;

    CrewController(CrewAccess access, CrewReader reader, CrewService service) {
        this.access = access;
        this.reader = reader;
        this.service = service;
    }

    @GetMapping("/list")
    Page list(Authentication auth, HttpServletResponse response,
              @RequestHeader(value=IDENTITY,defaultValue="PROVIDER") String identity,
              @RequestHeader(value=GRANT,required=false) String grant,
              @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size,
              @RequestParam(defaultValue="false") boolean pending) {
        response.setHeader("Cache-Control", "private, no-store");
        return reader.read(access.actor(auth, identity, grant), null, null, page, size, pending);
    }

    @GetMapping("/one")
    Page one(Authentication auth, HttpServletResponse response,
             @RequestHeader(value=IDENTITY,defaultValue="PROVIDER") String identity,
             @RequestHeader(value=GRANT,required=false) String grant,
             @RequestParam(required=false) UUID demandId, @RequestParam(required=false) UUID orderId,
             @RequestParam(required=false) UUID reservationId, @RequestParam(required=false) UUID taskId,
             @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="50") int size) {
        response.setHeader("Cache-Control", "private, no-store");
        return reader.read(access.actor(auth, identity, grant),
                new Query(demandId, orderId, reservationId, taskId), null, page, size, false);
    }

    @PostMapping("/change")
    Page change(Authentication auth, HttpServletResponse response,
                @RequestHeader(value=IDENTITY,defaultValue="PROVIDER") String identity,
                @RequestHeader(value=GRANT,required=false) String grant,
                @RequestHeader("Idempotency-Key") UUID key, @RequestBody Command command) {
        response.setHeader("Cache-Control", "private, no-store");
        Actor actor = access.actor(auth, identity, grant);
        Change result = service.change(actor, key, command);
        // 候选失效必须保留退回协调的记录，在事务成功后提示客户。
        if (result.expired()) throw Problem.CANDIDATE_INVALID.failure();
        return reader.read(actor, null, result.id(), 1, 1, false);
    }
}
