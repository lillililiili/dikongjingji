package com.lowaltitude.inspection.trade.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.infrastructure.persistence.PostgresUuidTypeHandler;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Stage;
import com.lowaltitude.inspection.trade.application.TradeLogistics.Sync;
import com.lowaltitude.inspection.trade.infrastructure.kuaidi100.Kuaidi100Client;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper;
import com.lowaltitude.inspection.trade.infrastructure.persistence.TradeLogisticsMapper.Task;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/** 仅测试库，所有发货快照及推送一并回滚。 */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class TradeLogisticsPostgresTest {
    @Test
    void dispatchAndSignedPushUseTheMigratedDatabase() throws Exception {
        var source = new UnpooledDataSource("org.postgresql.Driver", System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var config = new Configuration(new Environment("logistics-test", new JdbcTransactionFactory(), source));
        config.getTypeHandlerRegistry().register(PostgresUuidTypeHandler.class);
        config.addMapper(TradeLogisticsMapper.class);
        try (var session = new SqlSessionFactoryBuilder().build(config).openSession(false)) {
            try {
                exercise(session);
            } finally {
                session.rollback(true);
            }
        }
    }

    private void exercise(SqlSession session) throws Exception {
        var db = session.getConnection();
        try (var statement = db.createStatement(); var rows = statement.executeQuery("SELECT current_database()")) {
            rows.next();
            assertThat(rows.getString(1)).matches("inspection_e2e(_[a-z0-9_]+)?");
        }
        UUID id = UUID.randomUUID();
        try (var order = db.prepareStatement("""
                INSERT INTO trade_order(id, order_no, buyer_id, merchant_id, merchant_name, merchant_kind, sub_mchid,
                  source, city_code, delivery_mode, goods_minor, payable_minor, paid_minor, pay_before, status,
                  paid_at, shipped_at, idempotency_key, request_hash)
                SELECT ?, 'MO' || left(replace(gen_random_uuid()::text, '-', ''), 18),
                  (SELECT id FROM identity_user LIMIT 1), (SELECT id FROM identity_organization LIMIT 1),
                  '测试商家', 'FACTORY_DIRECT', 'test', 'MALL', '370500', 'EXPRESS', 100, 100, 100,
                  now(), 'SHIPPED', now(), now(), gen_random_uuid(), repeat('0',64)
                """)) {
            order.setObject(1, id);
            order.executeUpdate();
        }
        try (var delivery = db.prepareStatement("""
                INSERT INTO trade_order_delivery(order_id, mode, recipient_name, phone, city_name, address_detail,
                  carrier_name, tracking_no) VALUES (?, 'EXPRESS','收件人','13800000123','测试市','测试路','顺丰','SFTEST0001')
                """)) {
            delivery.setObject(1, id);
            delivery.executeUpdate();
        }
        var mapper = session.getMapper(TradeLogisticsMapper.class);
        var client = mock(Kuaidi100Client.class);
        when(client.configured()).thenReturn(true);
        when(client.subscribe(org.mockito.ArgumentMatchers.any())).thenReturn(Sync.ACTIVE);
        var service = new TradeLogisticsService(mapper, client, Set.of(id), Clock.systemUTC());
        service.registerTrialOrders();
        service.enqueue(id, "顺丰速运", "SFTEST0001");
        assertThat(service.summaries(List.of(id)).get(id).sync()).isEqualTo(Sync.PENDING);
        service.dispatchOne();
        service.dispatchOne();
        var captor = ArgumentCaptor.forClass(Task.class);
        verify(client).subscribe(captor.capture());
        Task task = captor.getValue();
        assertThat(task.phoneSuffix()).isEqualTo("0123");
        assertThat(task.carrierCode()).isEqualTo("shunfeng");
        assertThat(service.summaries(List.of(id)).get(id).sync()).isEqualTo(Sync.ACTIVE);

        String content = """
                {"status":"polling","lastResult":{"com":"shunfeng","nu":"SFTEST0001","state":"0","data":[
                {"ftime":"2026-12-21 18:26:00","statusCode":"0","areaName":"山东省,济南市","context":"已到达，张某 13800000123，取件码1234"},
                {"ftime":"2026-12-21 13:50:00","statusCode":"103","context":"已收件"}]}}
                """;
        String sign = sign(content, task);
        UUID subscription = task.subscriptionId();
        assertThat(service.receive(UUID.randomUUID(), content, sign)).isFalse();
        assertThat(service.receive(subscription, content, "0".repeat(32))).isFalse();
        String wrong = content.replace("SFTEST0001", "SFTEST0002");
        assertThat(service.receive(subscription, wrong, sign(wrong, task))).isFalse();
        String otherCarrier = content.replace("shunfeng", "yuantong");
        assertThat(service.receive(subscription, otherCarrier, sign(otherCarrier, task))).isFalse();
        assertThat(service.events(id)).isEmpty();

        var beans = new StaticListableBeanFactory();
        beans.addBean("logistics", service);
        var mvc = MockMvcBuilders.standaloneSetup(new TradeLogisticsController(
                beans.getBeanProvider(TradeLogisticsService.class))).build();
        String path = "/api/v1/trade/logistics/kuaidi100/" + subscription;
        mvc.perform(post(path).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("sign", sign).param("param", content)).andExpect(jsonPath("$.returnCode").value("200"));
        mvc.perform(post(path).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("sign", sign, sign).param("param", content)).andExpect(jsonPath("$.result").value(false));
        assertThat(service.receive(subscription, content, sign)).isTrue();
        assertThat(service.events(id)).hasSize(2);
        String older = content.replace("18:26:00", "14:30:00");
        assertThat(service.receive(subscription, older, sign(older, task))).isTrue();
        var latest = service.summaries(List.of(id)).get(id).latest();
        assertThat(latest.stage()).isEqualTo(Stage.IN_TRANSIT);
        assertThat(latest.occurredAt()).isEqualTo(Instant.parse("2026-12-21T10:26:00Z"));
        assertThat(latest.description()).isEqualTo("快件已到达山东省济南市");
        assertThat(service.events(id)).hasSize(3).startsWith(latest);
        String stopped = content.replace("polling", "abort");
        assertThat(service.receive(subscription, stopped, sign(stopped, task))).isTrue();
        assertThat(service.summaries(List.of(id)).get(id).sync()).isEqualTo(Sync.FAILED);
        assertThat(service.events(id)).hasSize(3);
        String signed = content.replace("polling", "shutdown").replace("18:26:00", "19:31:00")
                .replace("\"statusCode\":\"0\"", "\"statusCode\":\"301\"");
        assertThat(service.receive(subscription, signed, sign(signed, task))).isTrue();
        assertThat(service.receive(subscription, content, sign)).isTrue();
        var summary = service.summaries(List.of(id)).get(id);
        assertThat(summary.sync()).isEqualTo(Sync.FINISHED);
        assertThat(summary.latest().stage()).isEqualTo(Stage.SIGNED);
        try (var query = db.prepareStatement("SELECT status FROM trade_order WHERE id=?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                rows.next();
                assertThat(rows.getString(1)).isEqualTo("SHIPPED");
            }
        }
    }

    private static String sign(String content, Task task) throws Exception {
        byte[] bytes = (content + task.salt().toString().replace("-", "")).getBytes(StandardCharsets.UTF_8);
        return HexFormat.of().withUpperCase().formatHex(MessageDigest.getInstance("MD5").digest(bytes));
    }
}
