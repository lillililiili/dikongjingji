package com.lowaltitude.inspection.crew;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** 邀请和换人提醒随操作事务提交。只发状态，不含委托方、联系方式、作业地址或自由文本。 */
@Service
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@Transactional(propagation = Propagation.MANDATORY)
public class CrewNotifications {
    private final JdbcTemplate db;

    public CrewNotifications(JdbcTemplate db) {
        this.db = db;
    }

    /** 新建定向需求时调用。工作台仍从原有受邀需求待报价列表进入。 */
    public void created(UUID demandId) {
        UUID pilot = db.queryForObject("SELECT pilot_id FROM demand_crew WHERE demand_id=? AND task_id IS NULL",
                UUID.class, demandId);
        pilot(demandId, pilot, "收到作业邀请，待服务商确认主飞手与档期。");
    }

    public void changed(UUID eventId, UUID demandId, String action, UUID oldPilot, UUID newPilot, boolean root) {
        String message = switch (action) {
            case "confirm" -> "服务商已确认主飞手与档期";
            case "team" -> "服务商已更新协作人员安排";
            case "review", "unavailable" -> "作业安排需重新协调";
            case "propose" -> "服务商已推荐替代主飞手，待客户确认";
            case "accept" -> "客户已同意更换主飞手";
            case "reject" -> "客户拒绝更换主飞手，待服务商重新协调";
            case "expired" -> "候选飞手已不可用，待服务商重新协调";
            default -> throw new IllegalArgumentException("action");
        };
        String body = (root ? "未排期作业" : "本次作业") + "，" + message + "。";
        db.update("""
                INSERT INTO notification_message(recipient_id, category, event_code, title, body, target_type,
                                                 target_id, source_key, occurred_at)
                SELECT account_id,'DEMAND_QUOTE',?,'主飞手安排更新',?,'DEMAND',id,?,clock_timestamp()
                FROM demand WHERE id=? ON CONFLICT(source_key) DO NOTHING
                """, "CREW_" + action.toUpperCase(java.util.Locale.ROOT), body, "crew:" + eventId, demandId);
        // 换人后，已落地任务由原派工记录通知新接单人，未排期的邀请通过工作名片提醒。
        if (root || !action.equals("accept")) pilot(demandId, newPilot, body);
        if (root && !oldPilot.equals(newPilot)) pilot(demandId, oldPilot, "客户已同意调整未排期作业的主飞手。");
    }

    private void pilot(UUID demandId, UUID account, String body) {
        db.update("""
                INSERT INTO circle_notice(id,recipient_id,kind,body)
                SELECT gen_random_uuid(),p.id,'CREW',? FROM circle_profile p
                JOIN demand_crew c ON c.demand_id=? AND c.task_id IS NULL
                WHERE p.account_id=? AND p.identity_kind='PILOT' AND %s
                """.formatted(CrewEligibility.eligible("p.account_id", "c.provider_id")), body, demandId, account);
    }
}
