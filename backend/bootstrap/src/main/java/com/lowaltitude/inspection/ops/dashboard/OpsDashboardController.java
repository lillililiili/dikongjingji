package com.lowaltitude.inspection.ops.dashboard;

import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.dashboard.OpsDashboardService.OpsDashboardView;
import com.lowaltitude.inspection.ops.dashboard.OpsDashboardService.PendingView;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 经营概览和按角色汇总的工作台待办（contracts/openapi-ops-dashboard.yaml）。 */
@RestController
public final class OpsDashboardController {

    private final OpsDashboardService dashboard;
    private final OpsActors actors;

    public OpsDashboardController(OpsDashboardService dashboard, OpsActors actors) {
        this.dashboard = dashboard;
        this.actors = actors;
    }

    @GetMapping("/api/v1/ops/dashboard")
    public OpsDashboardView dashboard(Authentication authentication,
                                      @RequestParam(defaultValue = "30") int days) {
        var actor = actors.staff(authentication);
        return actors.isPlatformOperator(authentication) ? dashboard.dashboard(days) : dashboard.dashboard(days, actor.accountId());
    }

    @GetMapping("/api/v1/ops/dashboard/pending")
    public PendingView pending(Authentication authentication) {
        actors.staff(authentication);
        return dashboard.pending(actors.isPlatformOperator(authentication), actors.isPlatformSupport(authentication));
    }
}
