package com.lowaltitude.inspection.application.serviceflow;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.identity.domain.CurrentSubject;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Set;
import java.util.UUID;

/** Requires a migrated e2e database. All fixture data, notices and commands are rolled back. */
class FlightTasksPostgresIT {
    @Test
    void disabledPilotReleasesPendingWorkAndCanHandOverStartedWorkWithItsHistory() {
        String database = System.getenv("E2E_PG_DATABASE");
        assertThat(database).matches("inspection_e2e(?:_[a-z0-9_]+)?");
        var source = new DriverManagerDataSource("jdbc:postgresql://127.0.0.1:15438/" + database,
                "inspection_e2e", System.getenv("E2E_DATABASE_PASSWORD"));
        var db = new JdbcTemplate(source);
        var commands = new PilotCommands(db, new ObjectMapper().findAndRegisterModules());
        var accounts = new PilotAccounts(db, commands, new BCryptPasswordEncoder(4),
                Base64.getEncoder().encodeToString(new byte[32]));
        var tasks = new FlightTasks(db, accounts, commands, Clock.systemUTC());
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            UUID org = UUID.randomUUID(), operator = UUID.randomUUID(), order = UUID.randomUUID();
            db.update("""
                    INSERT INTO identity_organization(id,organization_code,organization_name,organization_type)
                    VALUES(?,?,'作业移交测试','PROVIDER')
                    """, org, org.toString());
            db.update("""
                    INSERT INTO identity_user(id,login_name,display_name,password_hash,default_organization_id)
                    VALUES(?,?,'测试操作员','!',?)
                    """, operator, operator.toString(), org);
            db.update("INSERT INTO identity_organization_member(organization_id,user_id) VALUES(?,?)", org, operator);
            CurrentSubject provider = new CurrentSubject(operator, Set.of("PROVIDER_OPERATOR"), org,
                    Set.of("inspection.pilot.manage"), 0);
            db.update("""
                    INSERT INTO service_order(id,order_no,demand_id,quote_id,quote_version,account_id,customer_kind,
                        contact_name,provider_id,provider_name,type,title,city_code,city_name,address,scope_text,
                        amount_minor,quote_method,quote_schedule,quote_duration_days,quote_deliverables,status,paid_at,plan_version)
                    VALUES(?,?,gen_random_uuid(),gen_random_uuid(),1,?,'PERSONAL','客户',?,'服务商','SURVEY','测绘',
                        '370500','东营','测试现场','采集',100,'航测','明日',1,'测绘数据','AWAITING_START',now(),1)
                    """, order, "IT" + order.toString().substring(0, 20), operator, org);
            UUID first = pilot(accounts, provider);
            UUID next = pilot(accounts, provider);
            var planned = Instant.now().plus(1, ChronoUnit.DAYS);
            UUID publishKey = UUID.randomUUID();
            var publish = new FlightTasks.Publish("航测外业", planned, first);
            var active = tasks.publish(provider, order, publishKey, publish);
            var pending = tasks.publish(provider, order, UUID.randomUUID(), new FlightTasks.Publish("复测", planned, first));
            CurrentSubject firstPilot = worker(first, org);
            var start = new PilotTasks.Progress(OrderProgressCode.SERVICE_STARTED, "已到场", "测绘机");
            assertThat(tasks.detail(firstPilot, active.id()).canStart()).isFalse();
            assertThatThrownBy(() -> tasks.progress(firstPilot, active.id(), 0, UUID.randomUUID(), start))
                    .isInstanceOf(PilotProblem.class);
            db.update("UPDATE service_order SET status='IN_SERVICE',started_at=now() WHERE id=?", order);
            tasks.progress(firstPilot, active.id(), 0, UUID.randomUUID(), start);
            assertThatThrownBy(() -> tasks.assign(provider, order, active.id(), next, 1, UUID.randomUUID()))
                    .isInstanceOf(PilotProblem.class);

            accounts.changeStatus(provider, first, UUID.randomUUID(), 0, "DISABLED", "flight-test");
            assertThat(tasks.publish(provider, order, publishKey, publish).id()).isEqualTo(active.id());
            var rows = tasks.list(provider, order);
            assertThat(rows).filteredOn(t -> t.id().equals(pending.id())).singleElement()
                    .satisfies(t -> assertThat(t.status()).isEqualTo(FlightTasks.State.AVAILABLE));
            assertThat(rows).filteredOn(t -> t.id().equals(active.id())).singleElement()
                    .satisfies(t -> assertThat(t.canTransfer()).isTrue());
            var transferred = tasks.assign(provider, order, active.id(), next, 1, UUID.randomUUID());
            assertThat(transferred.pilotId()).isEqualTo(next);
            assertThat(transferred.canTransfer()).isFalse();
            assertThat(transferred.status()).isEqualTo(FlightTasks.State.IN_PROGRESS);
            assertThat(transferred.progress()).extracting(PilotTasks.Event::eventCode)
                    .containsExactly("PUBLISHED","ASSIGNED","SERVICE_STARTED","ASSIGNED");
            assertThat(tasks.detail(worker(next, org), active.id()).deviceName()).isEqualTo("测绘机");
            assertThatThrownBy(() -> tasks.detail(firstPilot, active.id())).isInstanceOf(PlanResourceNotFoundException.class);
            tasks.progress(worker(next, org), active.id(), transferred.version(), UUID.randomUUID(),
                    new PilotTasks.Progress(OrderProgressCode.SERVICE_COMPLETED, "采集结束", null));
            assertThat(db.queryForObject("SELECT status FROM service_order WHERE id=?", String.class, order))
                    .isEqualTo("IN_SERVICE");

            UUID groundOrder = UUID.randomUUID();
            db.update("""
                    INSERT INTO service_order(id,order_no,demand_id,quote_id,quote_version,account_id,customer_kind,
                        contact_name,provider_id,provider_name,type,title,city_code,city_name,address,scope_text,
                        amount_minor,quote_method,quote_schedule,quote_duration_days,quote_deliverables,status,paid_at,plan_version)
                    VALUES(?,?,gen_random_uuid(),gen_random_uuid(),1,?,'PERSONAL','客户',?,'服务商','MAINTENANCE','机器人维保',
                        '370500','东营','测试现场','巡检机器人保养',100,'上门维保','明日',1,'维保记录','AWAITING_START',now(),1)
                    """, groundOrder, "IT" + groundOrder.toString().substring(0, 20), operator, org);
            assertThatThrownBy(() -> tasks.publish(provider, groundOrder, UUID.randomUUID(),
                    new FlightTasks.Publish("误派飞行作业", planned, null)))
                    .isInstanceOfSatisfying(PilotProblem.class, problem -> {
                        assertThat(problem.code).isEqualTo("PILOT_STATE_CONFLICT");
                        assertThat(problem).hasMessage("仅航拍和涉及无人机的测绘订单支持派发飞行作业");
                    });
            assertThat(db.queryForObject("SELECT count(*) FROM service_order_flight_task WHERE order_id=?",
                    Integer.class, groundOrder)).isZero();
        });
    }

    private UUID pilot(PilotAccounts accounts, CurrentSubject provider) {
        String mobile = "199" + String.format("%08d", java.util.concurrent.ThreadLocalRandom.current().nextInt(100_000_000));
        return accounts.create(provider, UUID.randomUUID(), new PilotAccounts.Input("测试飞手", mobile, null, null, null),
                "flight-test").pilot().id();
    }

    private CurrentSubject worker(UUID user, UUID org) {
        return new CurrentSubject(user, Set.of("PROVIDER_PILOT"), org, Set.of("inspection.pilot.work"), 0);
    }
}
