package com.lowaltitude.inspection.application.serviceflow;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.application.reservation.AesGcmSensitiveDataCipher;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.Set;
import java.util.UUID;

/** Simulate an administrative transfer without exposing a new transfer API. Each fixture is rolled back. */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+_test")
class PilotOrganizationBoundaryPostgresTest {
    private final UUID oldOrg = UUID.randomUUID(), newOrg = UUID.randomUUID(), user = UUID.randomUUID();
    private final UUID customer = UUID.randomUUID();
    private final CurrentSubject before = actor(oldOrg, 0), after = actor(newOrg, 1);
    private JdbcTemplate db;
    private PilotReminders inbox;
    private FlightTasks flights;
    private PilotTasks inspections;
    private PilotTaskFeed feed;
    private AesGcmSensitiveDataCipher cipher;

    @Test
    void transferredPilotOnlySeesAndCountsRemindersForTheCurrentOrganization() {
        isolated(() -> {
            UUID oldNotice = notice(flight(oldOrg, "ASSIGNED"), "PRO_SERVICE_ASSIGNED", "甲任务");
            assertThat(inbox.counts(before).unreadCount()).isOne();
            transfer();
            UUID newNotice = notice(flight(newOrg, "ASSIGNED"), "PRO_SERVICE_ASSIGNED", "乙任务");
            var page = inbox.list(after, false, 1, 20);
            assertThat(page.items()).extracting(PilotReminders.Reminder::title).containsExactly("乙任务");
            assertThat(page.total()).isOne();
            assertThat(page.unreadCount()).isOne();
            assertThat(inbox.counts(after).unreadCount()).isOne();
            assertThat(inbox.list(after, true, 1, 20).items()).extracting(PilotReminders.Reminder::id)
                    .containsExactly(newNotice);
            assertThat(isRead(oldNotice)).isFalse();
        });
    }

    @Test
    void markReadCannotTargetAnOldOrganizationReminder() {
        isolated(() -> {
            UUID oldNotice = notice(flight(oldOrg, "COMPLETED"), "PRO_SERVICE_ASSIGNED", "甲已完成");
            transfer();
            assertThatThrownBy(() -> inbox.markRead(after, oldNotice, UUID.randomUUID()))
                    .isInstanceOf(PlanResourceNotFoundException.class);
            assertThat(isRead(oldNotice)).isFalse();
        });
    }

    @Test
    void readAllLeavesOldOrganizationReadStateIntact() {
        isolated(() -> {
            UUID oldNotice = notice(flight(oldOrg, "ASSIGNED"), "PRO_SERVICE_ASSIGNED", "甲任务");
            transfer();
            UUID ownNotice = notice(flight(newOrg, "ASSIGNED"), "PRO_SERVICE_ASSIGNED", "乙任务");
            UUID key = UUID.randomUUID();
            inbox.markRead(after, null, key);
            assertThat(isRead(ownNotice)).isTrue();
            assertThat(isRead(oldNotice)).as("old organization's read state").isFalse();
            UUID newer = notice(flight(newOrg, "ASSIGNED"), "PRO_SERVICE_ASSIGNED", "新分配");
            inbox.markRead(after, null, key);
            assertThat(isRead(newer)).isFalse();
        });
    }

    @Test
    void bothFeedsRecheckMembershipAndOldTasksAndContactHistoryStayWithTheirProvider() {
        isolated(() -> {
            UUID pending = visit(oldOrg, "SCHEDULED");
            UUID accepted = visit(oldOrg, "ACCEPTED");
            UUID airborne = flight(oldOrg, "IN_PROGRESS");
            UUID finished = flight(oldOrg, "COMPLETED");
            UUID oldOffer = flight(oldOrg, "AVAILABLE");
            assertThat(feed.list(before, "MINE", null, 1, 20).items()).extracting(PilotTasks.Task::visitId)
                    .containsExactlyInAnyOrder(pending, accepted, airborne, finished);
            assertThat(inspections.contact(before, pending, "before-transfer")).isEqualTo("13900000009");
            assertThat(inspections.detail(before, accepted).contactMobileMasked()).isEqualTo("139****0009");
            transfer();
            UUID currentFlight = flight(newOrg, "ASSIGNED");
            UUID currentVisit = visit(newOrg, "SCHEDULED");
            UUID currentOffer = flight(newOrg, "AVAILABLE");
            assertThatThrownBy(() -> inbox.counts(before)).isInstanceOf(PlanResourceNotFoundException.class);
            assertThatThrownBy(() -> feed.list(before, "MINE", null, 1, 20))
                    .isInstanceOf(PlanResourceNotFoundException.class);
            assertThatThrownBy(() -> feed.list(actor(newOrg, 0), "HALL", null, 1, 20))
                    .isInstanceOf(PlanForbiddenException.class);
            assertThat(feed.list(after, "MINE", null, 1, 20).items()).extracting(PilotTasks.Task::visitId)
                    .containsExactlyInAnyOrder(currentVisit, currentFlight);
            assertThat(feed.list(after, "HALL", null, 1, 20).items()).extracting(PilotTasks.Task::visitId)
                    .containsExactly(currentOffer);
            assertThatThrownBy(() -> flights.claim(after, oldOffer, 0, UUID.randomUUID(), false))
                    .isInstanceOf(PlanResourceNotFoundException.class);
            for (UUID visit : Set.of(pending, accepted)) {
                assertThatThrownBy(() -> inspections.detail(after, visit))
                        .isInstanceOf(PlanResourceNotFoundException.class);
                assertThatThrownBy(() -> inspections.contact(after, visit, "forbidden"))
                        .isInstanceOf(PlanResourceNotFoundException.class);
            }
            for (UUID task : Set.of(airborne, finished)) {
                assertThatThrownBy(() -> flights.detail(after, task)).isInstanceOf(PlanResourceNotFoundException.class);
            }
            assertThat(db.queryForList("""
                    SELECT v.status FROM inspection_service_visit v JOIN inspection_service_order o
                    ON o.id=v.service_order_id WHERE v.pilot_id=? AND o.provider_id=?
                    """, String.class, user, oldOrg)).containsExactlyInAnyOrder("SCHEDULED", "ACCEPTED");
            assertThat(db.queryForList("""
                    SELECT f.status FROM service_order_flight_task f JOIN service_order o
                    ON o.id=f.order_id WHERE f.pilot_id=? AND o.provider_id=?
                    """, String.class, user, oldOrg)).containsExactlyInAnyOrder("IN_PROGRESS", "COMPLETED");
            assertThat(db.queryForList("""
                    SELECT request_id FROM inspection_pilot_history WHERE pilot_id=? AND action='CONTACT'
                    """, String.class, user)).containsExactly("before-transfer");
        });
    }

    @Test
    void transferPreservesAlreadyReadHistoryAndCurrentOrganizationRecalledNotices() {
        isolated(() -> {
            UUID oldVisit = visit(oldOrg, "SCHEDULED");
            UUID previousRead = notice(oldVisit, "ASSIGNED", "原机构已读");
            UUID previousUnread = notice(oldVisit, "RESCHEDULED", "原机构未读");
            inbox.markRead(before, previousRead, UUID.randomUUID());
            transfer();
            UUID current = visit(newOrg, "SCHEDULED");
            UUID activeNotice = notice(current, "ASSIGNED", "本机构已指派");
            UUID recalled = visit(newOrg, "SCHEDULED");
            // Trigger the production recall notification without removing the visit history.
            db.update("""
                    UPDATE inspection_service_visit SET pilot_id=NULL,pilot_assigned_at=NULL,pilot_source=NULL,
                        updated_by=?, version=version+1 WHERE id=?
                    """, customer, recalled);
            var page = inbox.list(after, false, 1, 20);
            assertThat(page.items()).extracting(PilotReminders.Reminder::kind)
                    .containsExactlyInAnyOrder("ASSIGNED", "RECALLED");
            assertThat(page.items()).filteredOn(r -> r.id().equals(activeNotice))
                    .singleElement().satisfies(r -> assertThat(r.visitId()).isEqualTo(current));
            assertThat(page.items()).filteredOn(r -> r.kind().equals("RECALLED"))
                    .singleElement().satisfies(r -> assertThat(r.visitId()).isNull());
            assertThatThrownBy(() -> inbox.markRead(after, previousRead, UUID.randomUUID()))
                    .isInstanceOf(PlanResourceNotFoundException.class);
            inbox.markRead(after, null, UUID.randomUUID());
            assertThat(inbox.counts(after).unreadCount()).isZero();
            assertThat(inbox.list(after, true, 1, 20).total()).isZero();
            assertThat(isRead(previousRead)).isTrue();
            assertThat(isRead(previousUnread)).isFalse();
            assertThat(isRead(activeNotice)).isTrue();
        });
    }

    @Test
    void onlyCurrentAssigneesCanSeeDirectAndQuotedTaskDetailsWithTheirOwnDeliverables() {
        isolated(() -> {
            UUID direct = flight(oldOrg, "COMPLETED");
            UUID order = UUID.randomUUID();
            db.update("""
                    INSERT INTO service_order(id,order_no,account_id,customer_kind,contact_name,provider_id,provider_name,
                        type,title,city_code,city_name,address,scope_text,demand_id,quote_id,quote_version,quote_method,
                        quote_schedule,quote_duration_days,quote_deliverables,service_method,plan_version,amount_minor,
                        paid_at,status,started_at)
                    VALUES(?,?,?,'PERSONAL','测绘联系人',?,'测试机构','SURVEY','测绘','370500','东营市','测试地址','场地',
                           ?,?,1,'无人机测绘','次日',1,'实景模型','UAV_SURVEY',1,10000,now(),'IN_SERVICE',now())
                    """, order, number(order), customer, oldOrg, UUID.randomUUID(), UUID.randomUUID());
            UUID quoted = assign(order, "IN_PROGRESS");
            assertThat(flights.detail(before, quoted).deliverables()).containsExactly("实景模型");
            var detail = flights.detail(before, direct);
            assertThat(detail.contactName()).isEqualTo("测试联系人");
            assertThat(detail.deliverables()).isEmpty();
            transfer();
            assertThatThrownBy(() -> flights.detail(after, direct)).isInstanceOf(PlanResourceNotFoundException.class);
            assertThatThrownBy(() -> flights.detail(after, quoted)).isInstanceOf(PlanResourceNotFoundException.class);
        });
    }

    private void isolated(Runnable exercise) {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        db = new JdbcTemplate(source);
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(status -> {
            status.setRollbackOnly();
            assertThat(db.queryForObject("SELECT current_database()", String.class))
                    .matches("inspection_e2e_[a-z0-9_]+_test");
            for (UUID id : Set.of(oldOrg, newOrg)) {
                db.update("""
                        INSERT INTO identity_organization(id, organization_code, organization_name, organization_type)
                        VALUES(?, ?, ?, 'PROVIDER')
                        """, id, id.toString(), id.equals(oldOrg) ? "甲机构" : "乙机构");
            }
            db.update("""
                    INSERT INTO identity_user(id, login_name, display_name, password_hash, default_organization_id)
                    VALUES(?, ?, '转岗测试飞手', '!', ?)
                    """, user, user.toString(), oldOrg);
            db.update("""
                    INSERT INTO identity_user(id, login_name, display_name, password_hash)
                    VALUES(?, ?, '隔离验收客户', '!')
                    """, customer, customer.toString());
            enroll(oldOrg);
            db.update("INSERT INTO identity_provider_pilot(user_id, organization_id) VALUES(?, ?)", user, oldOrg);

            byte[] key = new byte[32];
            new SecureRandom().nextBytes(key);
            String secret = Base64.getEncoder().encodeToString(key);
            cipher = new AesGcmSensitiveDataCipher(secret);
            var commands = new PilotCommands(db, new ObjectMapper().findAndRegisterModules());
            var accounts = new PilotAccounts(db, commands, new BCryptPasswordEncoder(4), secret);
            inbox = new PilotReminders(db, accounts, commands);
            flights = new FlightTasks(db, accounts, commands, Clock.systemUTC());
            inspections = new PilotTasks(db, accounts, commands, null, Clock.systemUTC(), secret);
            feed = new PilotTaskFeed(db, accounts, inspections, flights);
            exercise.run();
        });
    }

    private CurrentSubject actor(UUID org, int tokenVersion) {
        return new CurrentSubject(user, Set.of("PROVIDER_PILOT"), org, Set.of("inspection.pilot.work"), tokenVersion);
    }

    private void enroll(UUID org) {
        db.update("INSERT INTO identity_organization_member(organization_id, user_id) VALUES(?, ?)", org, user);
        assertThat(db.update("""
                INSERT INTO identity_user_role(user_id, organization_id, role_id, valid_from)
                SELECT ?, ?, id, now() - interval '1 day' FROM identity_role WHERE role_code='PROVIDER_PILOT'
                """, user, org)).isOne();
    }

    private void transfer() {
        db.update("""
                UPDATE identity_organization_member SET member_status='DISABLED', removed_at=now()
                WHERE user_id=? AND organization_id=?
                """, user, oldOrg);
        db.update("""
                UPDATE identity_user_role SET valid_until=now()
                WHERE user_id=? AND organization_id=?
                """, user, oldOrg);
        enroll(newOrg);
        db.update("UPDATE identity_provider_pilot SET organization_id=?,version=version+1 WHERE user_id=?", newOrg, user);
        db.update("UPDATE identity_user SET default_organization_id=?,token_version=token_version+1 WHERE id=?", newOrg, user);
    }

    private UUID visit(UUID org, String status) {
        UUID booking = UUID.randomUUID(), plan = UUID.randomUUID(), order = UUID.randomUUID(), id = UUID.randomUUID();
        db.update("""
                INSERT INTO inspection_reservation(id,reservation_no,customer_id,provider_id,service_title_snapshot,
                    city_code,address_ciphertext,contact_name_ciphertext,contact_mobile_ciphertext,agreement_version,
                    created_by,updated_by)
                VALUES(?,?,?,?,'巡检任务','370500',?,?,?,'TEST',?,?)
                """, booking, number(booking), customer, org, encrypted("测试地点"), encrypted("测试联系人"),
                encrypted("13900000009"), customer, customer);
        db.update("""
                INSERT INTO inspection_service_plan(id,plan_no,reservation_id,provider_id,plan_version,status,
                    service_date,valid_until,total_amount_minor,created_by,updated_by)
                VALUES(?,?,?,?,1,'CONFIRMED',current_date,now()+interval '1 day',10000,?,?)
                """, plan, number(plan), booking, org, customer, customer);
        db.update("""
                INSERT INTO inspection_service_order(id,service_order_no,reservation_id,plan_id,customer_id,
                    provider_id,service_snapshot,created_by,updated_by,status)
                VALUES(?,?,?,?,?,?,'{"quotedServiceMethod":"UAV"}'::jsonb,?,?,?)
                """, order, number(order), booking, plan, customer, org, customer, customer,
                "ACCEPTED".equals(status) ? "ACCEPTED" : "ARRANGING");
        db.update("""
                INSERT INTO inspection_service_visit(id,service_order_id,visit_no,planned_date,planned_start_at,status,
                    pilot_id,pilot_source,pilot_assigned_at,created_by,updated_by)
                VALUES(?,?,1,current_date,now(),?,?,'ASSIGN',now(),?,?)
                """, id, order, status, user, customer, customer);
        return id;
    }

    private byte[] encrypted(String value) {
        return cipher.encrypt(value).getBytes(StandardCharsets.UTF_8);
    }

    private UUID flight(UUID org, String state) {
        UUID order = UUID.randomUUID();
        db.update("""
                INSERT INTO service_order(id,order_no,account_id,customer_kind,contact_name,provider_id,provider_name,
                    type,title,city_code,city_name,address,scope_text,booking_key,requested_visit_at,source_service_id,
                    plan_version,amount_minor,paid_at,status,started_at)
                VALUES(?,?,?,'PERSONAL','测试联系人',?,'测试机构','AERIAL','实景拍摄','370500','东营市',
                       '测试地址','场地',?,now()+interval '1 day',?,1,10000,now(),'IN_SERVICE',now())
                """, order, number(order), customer, org, UUID.randomUUID(), UUID.randomUUID());
        return assign(order, state);
    }

    private UUID assign(UUID order, String state) {
        UUID id = UUID.randomUUID();
        db.update("""
                INSERT INTO service_order_flight_task(id,order_id,title,planned_start_at,status,pilot_id)
                VALUES(?,?,'测试飞行',now()+interval '1 day',?,?)
                """, id, order, state, "AVAILABLE".equals(state) ? null : user);
        return id;
    }

    private UUID notice(UUID task, String event, String title) {
        UUID id = UUID.randomUUID();
        db.update("""
                INSERT INTO notification_message(id,recipient_id,category,event_code,title,body,target_type,
                        target_id,source_key,occurred_at)
                VALUES(?,?,'PILOT_TASK',?,?,'测试任务提醒','PILOT_TASK',?,?,now())
                """, id, user, event, title, task, id.toString());
        return id;
    }

    private boolean isRead(UUID message) {
        return db.queryForObject("SELECT read_at IS NOT NULL FROM notification_message WHERE id=?", Boolean.class, message);
    }

    private static String number(UUID id) {
        return id.toString().replace("-", "").substring(0, 20);
    }
}
