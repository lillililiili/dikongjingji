package com.lowaltitude.inspection.activity.application;

import static com.lowaltitude.inspection.activity.application.ActivityEnrollmentController.customer;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.lowaltitude.inspection.activity.application.contest.ContestActions;
import com.lowaltitude.inspection.activity.application.contest.ContestAwards;
import com.lowaltitude.inspection.activity.application.contest.ContestRecords;
import com.lowaltitude.inspection.ops.OpsActors;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(prefix="spring.datasource",name="url")
public class ContestEntryController {
    private static final String OPS="/api/v1/ops/contests/";
    private static final String MY="/api/v1/contests/";
    private final OpsActors actors;
    private final ContestRecords records;
    private final ContestActions changes;
    private final ContestAwards awards;

    public ContestEntryController(OpsActors actors,ContestRecords records,ContestActions changes,ContestAwards awards) {
        this.actors=actors;this.records=records;this.changes=changes;this.awards=awards;
    }
    private ResponseEntity<ObjectNode> privateResponse(ObjectNode data) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(data);
    }

    @GetMapping(MY+"mine")
    ResponseEntity<ObjectNode> mine(Authentication auth,@RequestParam(required=false) UUID id) {
        return privateResponse(records.desk(customer(auth),null,id,false));
    }
    @GetMapping(OPS+"desk")
    ResponseEntity<ObjectNode> desk(Authentication auth,@RequestParam UUID activityId) {
        return privateResponse(records.desk(actors.operator(auth).accountId(),activityId,null,true));
    }
    @PostMapping(OPS+"{action:approve|return|check|publish|revoke|quick|batch}")
    ResponseEntity<ObjectNode> manage(Authentication auth,@PathVariable String action,@RequestBody ObjectNode body) {
        return privateResponse(changes.execute(actors.operator(auth).accountId(),action,body,true));
    }
    @PostMapping(MY+"{action:signup|withdraw|claim}")
    ResponseEntity<ObjectNode> apply(Authentication auth,@PathVariable String action,@RequestBody ObjectNode body) {
        UUID actor=customer(auth);
        if(action.equals("claim"))awards.attempt(actor);
        return privateResponse(changes.execute(actor,action,body,false));
    }
    @PostMapping(OPS+"export")
    ResponseEntity<ObjectNode> issue(Authentication auth,@RequestBody ObjectNode body) {
        return privateResponse(awards.export(actors.operator(auth).accountId(),true,body));
    }
    @PostMapping(MY+"export")
    ResponseEntity<ObjectNode> download(Authentication auth,@RequestBody ObjectNode body) {
        return privateResponse(awards.export(customer(auth),false,body));
    }
}
