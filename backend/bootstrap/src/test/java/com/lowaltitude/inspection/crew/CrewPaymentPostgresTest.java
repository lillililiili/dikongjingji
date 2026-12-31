package com.lowaltitude.inspection.crew;

import static com.lowaltitude.inspection.crew.CrewFixture.isolated;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import com.lowaltitude.inspection.demand.application.DemandException;
import com.lowaltitude.inspection.infrastructure.persistence.PostgresUuidTypeHandler;
import com.lowaltitude.inspection.serviceorder.application.ServiceOrderApplicationConfiguration;
import com.lowaltitude.inspection.serviceorder.application.ServiceOrderPorts;
import com.lowaltitude.inspection.serviceorder.application.ServiceOrderService;
import com.lowaltitude.inspection.serviceorder.infrastructure.persistence.ServiceOrderMapper;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.test.util.ReflectionTestUtils;

/** 同一回滚事务内验证两种串行顺序。由交易模块确认后的业务回调开始，不接支付渠道。 */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class CrewPaymentPostgresTest {
    @Test
    void paymentDoesNotAcceptPendingReplacementOrReleaseFlightToHall() {
        isolated(f -> exercise(f, true));
    }

    @Test
    void approvalDoesNotPayOrderAndReceiptKeepsApprovedPilot() {
        isolated(f -> exercise(f, false));
    }

    private static void exercise(CrewFixture f, boolean paymentFirst) {
        f.act(f.provider, f.root, 1, "confirm");
        UUID order = f.flightOrder();
        f.db.update("""
                UPDATE service_order SET status='AWAITING_PAYMENT', version=1, plan_version=1,
                    provider_id=?, account_id=?, amount_minor=19800 WHERE id=?
                """, f.org, f.customer.account(), order);
        f.act(f.provider, f.root, 2, "propose");
        for (String table : new String[]{"service_order_delivery", "service_order_payment", "service_order_event"}) {
            f.db.execute("CREATE TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)");
        }
        var source = f.db.getDataSource();
        var config = new Configuration(new Environment("crew", new SpringManagedTransactionFactory(), source));
        config.setMapUnderscoreToCamelCase(true);
        config.getTypeHandlerRegistry().register(PostgresUuidTypeHandler.class);
        config.addMapper(ServiceOrderMapper.class);
        var mapper = new SqlSessionTemplate(new SqlSessionFactoryBuilder().build(config))
                .getMapper(ServiceOrderMapper.class);
        var channel = mock(ServiceOrderPorts.Payments.class);
        ServiceOrderService orders = ReflectionTestUtils.invokeMethod(new ServiceOrderApplicationConfiguration(),
                "serviceOrderService", mapper, channel, mock(ServiceOrderPorts.People.class),
                mock(ServiceOrderPorts.Files.class), new DataSourceTransactionManager(source));
        UUID attempt = UUID.randomUUID(), trade = UUID.randomUUID();
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        mapper.insertPayment(attempt, order, trade, 19800L, now.plusMinutes(15), now);

        var approval = new CrewModel.Command(f.root, 3, "accept", null, null, null);
        UUID key = UUID.randomUUID();
        if (paymentFirst) {
            assertThat(orders.onPaymentConfirmed(trade, attempt)).isTrue();
            assertThat(f.row(f.provider, f.root).pilot().id()).isEqualTo(f.work.account());
            assertThat(f.row(f.customer, f.root).canRespond()).isTrue();
            assertThatThrownBy(() -> f.flight(order)).isInstanceOf(DemandException.class);
            assertThat(f.count("service_order_flight_task")).isZero();
            assertThat(f.count("demand_crew")).isOne();
            f.service.change(f.customer, key, approval);
        } else {
            f.service.change(f.customer, key, approval);
            assertThat(mapper.lockOrderById(order).status()).isEqualTo("AWAITING_PAYMENT");
            assertThat(mapper.findPayment(attempt, trade).status()).isEqualTo("PENDING");
            assertThat(f.count("service_order_event")).isZero();
            assertThat(orders.onPaymentConfirmed(trade, attempt)).isTrue();
        }
        UUID flight = f.flight(order);
        assertThat(orders.onPaymentConfirmed(trade, attempt)).isTrue();
        f.service.change(f.customer, key, approval);
        assertThat(mapper.lockOrderById(order).status()).isEqualTo("AWAITING_START");
        assertThat(mapper.findPayment(attempt, trade).status()).isEqualTo("PAID");
        assertThat(f.db.queryForList("SELECT event_type FROM service_order_event", String.class))
                .containsExactly("PAID");
        assertThat(f.count("demand_crew_event")).isEqualTo(3);
        assertThat(f.count("notification_message")).isEqualTo(3);
        assertThat(f.count("service_order_flight_task")).isOne();
        assertThat(f.db.queryForObject("""
                SELECT count(*) FROM service_order_flight_task t JOIN demand_crew c ON c.task_id=t.id
                WHERE t.id=? AND t.status='ASSIGNED' AND t.pilot_id=? AND c.pilot_id=t.pilot_id AND c.status='OK'
                """, Integer.class, flight, f.candidate)).isOne();
        assertThat(f.page(f.work).items()).isEmpty();
        verifyNoInteractions(channel);
    }
}
