package com.lowaltitude.inspection.content.application.selection;

import static com.lowaltitude.inspection.content.application.selection.SelectionDesk.*;

import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.ops.OpsActors;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/ops/content/selection")
@ConditionalOnProperty(prefix="spring.datasource", name="url")
public class SelectionController {
    private final OpsActors actors;
    private final SelectionDesk desk;

    public SelectionController(OpsActors actors, SelectionDesk desk) {
        this.actors = actors;
        this.desk = desk;
    }

    @GetMapping
    public Page list(Authentication auth, @RequestParam(required=false) Topic topic,
                     @RequestParam(required=false) Status status, @RequestParam(defaultValue="1") int page,
                     @RequestParam(defaultValue="20") int size) {
        return desk.list(actors.operator(auth).accountId(),topic,status,page,size);
    }

    @PostMapping("/sources")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void register(Authentication auth,@RequestBody Grant form) {
        desk.register(actors.operator(auth).accountId(),form);
    }

    @PostMapping("/sources/{id}/revoke")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(Authentication auth,@PathVariable UUID id) {
        desk.revoke(actors.operator(auth).accountId(),id);
    }

    @PostMapping("/search")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void search(Authentication auth) {
        desk.queue(actors.operator(auth).accountId());
    }

    @PostMapping("/materials")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void submit(Authentication auth,@RequestBody Material form) {
        desk.submit(actors.operator(auth).accountId(),form);
    }

    @PostMapping("/items/{id}/withdraw")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void withdraw(Authentication auth,@PathVariable UUID id) {
        desk.withdraw(actors.operator(auth).accountId(),id);
    }
}
