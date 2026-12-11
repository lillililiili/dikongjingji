package com.lowaltitude.inspection.ops.pagecontent;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import com.lowaltitude.inspection.ops.OpsActors;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class PromotionController {
    private static final String OPS = "/api/v1/ops/home/promotions";
    private final PromotionService service;
    private final PromotionTargets targets;
    private final OpsActors actors;
    private final Clock clock;

    public PromotionController(PromotionService service, PromotionTargets targets, OpsActors actors, Clock clock) {
        this.service=service;
        this.targets=targets;
        this.actors=actors;
        this.clock=clock;
    }

    public record Items<T>(List<T> items) {}
    public record Guard(Integer version) {}
    public record Copy(Integer version, String cityCode) {}
    public record Restore(Integer version, Integer revision) {}

    @GetMapping(value="/api/v1/home/carousel", params="format=2")
    public PromotionService.Feed home(@RequestParam String cityCode) {
        return service.published(cityCode);
    }

    @GetMapping(OPS)
    public PageContentOpsService.Page<PromotionService.Item> list(Authentication auth,
            @RequestParam(required=false) String cityCode, @RequestParam(required=false) String state,
            @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size) {
        actors.operator(auth);
        return service.list(cityCode,state,page,size);
    }

    @GetMapping(OPS+"/targets")
    public Items<PromotionTargets.Option> targets(Authentication auth,@RequestParam String cityCode,
            @RequestParam String type,@RequestParam(defaultValue="") String q,@RequestParam(required=false) Instant at) {
        actors.operator(auth);
        var now = clock.instant();
        return new Items<>(targets.searchAt(PromotionService.cityCode(cityCode),type,q,at != null && at.isAfter(now) ? at : now));
    }

    @GetMapping(OPS+"/{city}/{id}")
    public PromotionService.Item get(Authentication auth,@PathVariable String city,@PathVariable String id) {
        actors.operator(auth);
        return service.get(city,id);
    }

    @PostMapping(OPS+"/{city}")
    @ResponseStatus(HttpStatus.CREATED)
    public PromotionService.Item create(Authentication auth,@PathVariable String city,@RequestBody PromotionService.Change input) {
        return service.save(city,null,input,actors.operator(auth));
    }

    @PutMapping(OPS+"/{city}/{id}")
    public PromotionService.Item save(Authentication auth,@PathVariable String city,@PathVariable String id,
            @RequestBody PromotionService.Change input) {
        return service.save(city,id,input,actors.operator(auth));
    }

    @PostMapping(OPS+"/{city}/{id}/offline")
    public PromotionService.Item offline(Authentication auth,@PathVariable String city,@PathVariable String id,@RequestBody Guard guard) {
        return service.offline(city,id,guard.version(),actors.operator(auth));
    }

    @DeleteMapping(OPS+"/{city}/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(Authentication auth,@PathVariable String city,@PathVariable String id,@RequestParam int version) {
        service.delete(city,id,version,actors.operator(auth));
    }

    @PostMapping(OPS+"/{city}/{id}/copy")
    @ResponseStatus(HttpStatus.CREATED)
    public PromotionService.Item copy(Authentication auth,@PathVariable String city,@PathVariable String id,@RequestBody Copy input) {
        return service.copy(city,id,input.version(),input.cityCode(),actors.operator(auth));
    }

    @GetMapping(OPS+"/{city}/order")
    public Items<PromotionService.Item> order(Authentication auth,@PathVariable String city) {
        actors.operator(auth);
        return new Items<>(service.order(city));
    }

    @PutMapping(OPS+"/{city}/order")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reorder(Authentication auth,@PathVariable String city,@RequestBody Items<PromotionService.Position> input) {
        service.reorder(city,input.items(),actors.operator(auth));
    }

    @GetMapping(OPS+"/{city}/{id}/history")
    public Items<PromotionService.Revision> history(Authentication auth,@PathVariable String city,@PathVariable String id) {
        actors.operator(auth);
        return new Items<>(service.history(city,id));
    }

    @PostMapping(OPS+"/{city}/{id}/restore")
    public PromotionService.Item restore(Authentication auth,@PathVariable String city,@PathVariable String id,@RequestBody Restore input) {
        return service.restore(city,id,input.version(),input.revision(),actors.operator(auth));
    }
}
