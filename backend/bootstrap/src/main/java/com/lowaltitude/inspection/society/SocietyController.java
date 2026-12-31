package com.lowaltitude.inspection.society;

import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.society.Society.*;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.http.CacheControl;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class SocietyController {
    private final SocietyDirectory directory;
    private final SocietyCommands changes;
    private final OpsActors actors;

    public SocietyController(SocietyDirectory directory, SocietyCommands changes, OpsActors actors) {
        this.directory = directory;
        this.changes = changes;
        this.actors = actors;
    }

    @GetMapping("/api/v1/societies")
    ResponseEntity<Page> list(@ModelAttribute SocietyDirectory.Filter filter) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(directory.list(filter, null, false));
    }

    @GetMapping("/api/v1/societies/{id}")
    ResponseEntity<Profile> profile(@PathVariable UUID id) {
        var filter = new SocietyDirectory.Filter(null,null,null,null,null,1,1);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(directory.list(filter,id,false).items().getFirst());
    }

    @GetMapping("/api/v1/ops/societies")
    ResponseEntity<Page> manage(Authentication auth, @ModelAttribute SocietyDirectory.Filter filter) {
        actors.operator(auth);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(directory.list(filter,null,true));
    }

    @PostMapping("/api/v1/ops/societies/{action}")
    Receipt change(Authentication auth, @PathVariable Action action, @RequestBody Command command) {
        return changes.execute(actors.operator(auth).accountId(),action,command);
    }
}
