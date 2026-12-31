package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleOpsViews.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.lowaltitude.inspection.ops.common.OpsException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class CircleOpsPostgresTest {
    private final UUID owner = UUID.randomUUID(), peer = UUID.randomUUID(), mod = UUID.randomUUID();
    private final UUID post = UUID.randomUUID(), comment = UUID.randomUUID(), report = UUID.randomUUID();
    private JdbcTemplate jdbc;
    private CircleOpsService service;
    private CircleOpsModeration moderation;

    private void isolated(Runnable test) throws Exception {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        jdbc = new JdbcTemplate(source);
        String migration = new ClassPathResource("db/migration/content/V032__circle.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        String messages = new ClassPathResource("db/migration/content/V033__circle_messages.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        String privateMessages = new ClassPathResource("db/migration/content/V034__circle_private.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(status -> {
            status.setRollbackOnly();
            assertThat(jdbc.queryForObject("SELECT current_database()", String.class)).startsWith("inspection_e2e_");
            String schema = "circle_ops_" + UUID.randomUUID().toString().replace("-", "");
            jdbc.execute("CREATE SCHEMA " + schema);
            jdbc.execute("SET LOCAL search_path TO " + schema);
            for (String table : List.of("identity_user", "identity_role", "identity_user_role", "identity_permission",
                    "identity_organization", "identity_organization_member", "identity_role_permission",
                    "identity_provider_pilot", "platform_city")) {
                jdbc.execute("CREATE TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)");
            }
            jdbc.execute(migration);
            jdbc.execute(messages);
            jdbc.execute(privateMessages);
            jdbc.execute("""
                    INSERT INTO platform_city(city_code,city_name,city_pinyin,city_initials,province_code,
                            province_name,province_pinyin,province_initials,service_status)
                    VALUES('370100','济南市','jinan','jn','370000','山东','shandong','sd','OPEN')
                    """);
            jdbc.execute("INSERT INTO identity_role(role_code,role_name,scope_type) VALUES ('CUSTOMER','用户','GLOBAL')");
            for (var profile : List.of(owner, peer)) {
                UUID user = UUID.randomUUID();
                jdbc.update("INSERT INTO identity_user(id,login_name,display_name,password_hash) VALUES(?,?,?,?)",
                        user, user.toString(), "不公开的姓名", "!");
                jdbc.update("INSERT INTO identity_user_role(user_id,role_id) SELECT ?,id FROM identity_role", user);
                jdbc.update("INSERT INTO circle_profile(id,account_id,identity_kind,name,public_confirmed) VALUES (?,?,'CUSTOMER',?,true)",
                        profile, user, profile.equals(owner) ? "帖子作者" : "其他用户");
            }
            jdbc.update("INSERT INTO circle_post(id,owner_id,category,city_code,title,body) VALUES (?,?,'TECH','370100','测绘','航线规划')", post, owner);
            var db = JdbcClient.create(jdbc);
            service = new CircleOpsService(db);
            moderation = new CircleOpsModeration(db);
            test.run();
        });
    }

    @Test void rechecksCityAtApprovalAndAcceptsNationwidePosts() throws Exception {
        isolated(() -> {
            jdbc.execute("UPDATE platform_city SET service_status='CLOSED'");
            assertThatThrownBy(() -> apply(post, "APPROVE", 1, null, null)).isInstanceOf(OpsException.class);
            assertThat(service.detail(post, 1, 10).history()).isEmpty();
            jdbc.execute("UPDATE circle_post SET city_code='ALL'");
            apply(post, "APPROVE", 1, null, null);
            assertThat(service.detail(post, 1, 10).post().cityName()).isEqualTo("全国");
            assertThat(service.queue("posts", "PUBLISHED", "", "全国", 1, 15).total()).isOne();
        });
    }

    @Test void showsOnlyTheReportedMessageUntilResolvedAndExcludesItFromSubsequentSearch() throws Exception {
        isolated(() -> {
            UUID reported = UUID.randomUUID();
            String evidence = "/api/v1/circle/media/" + UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO circle_message(id, sender_id, recipient_id, request_id, body, image)
                    VALUES (?,?,?,?,'单条证据',?), (?,?,?,?,'会话其他内容','')
                    """, reported, peer, owner, UUID.randomUUID(), evidence, UUID.randomUUID(), peer, owner, UUID.randomUUID());
            jdbc.update("""
                    INSERT INTO circle_report(id,reporter_id,target_id,target_type,message_id,evidence_image,excerpt,reason)
                    VALUES (?,?,?,'MESSAGE',?,?,'单条证据','不当私信')
                    """, report, owner, peer, reported, evidence);
            assertThat(service.pending()).isEqualTo(new Pending(1, 1));
            var queue = service.queue("reports", "OPEN", "", "单条证据", 1, 15);
            assertThat(queue.toString()).contains("单条证据", evidence).doesNotContain("会话其他内容", reported.toString());
            apply(report, "RESOLVE", 1, null, "已处置");
            assertThat(service.pending()).isEqualTo(new Pending(1, 0));
            var closed = service.queue("reports", "CLOSED", "", "", 1, 15);
            assertThat(closed.items()).hasSize(1);
            assertThat(closed.toString()).doesNotContain("单条证据", evidence, "会话其他内容");
            assertThat(service.queue("reports", "", "", "单条证据", 1, 15).total()).isZero();
        });
    }

    private Result apply(Object id, String action, int version, Boolean value, String reason) {
        return moderation.apply(new Command(id.toString(), action, version, value, reason, null), mod, "平台运营");
    }

    @Test void reviewPinTakeDownAndRestoreRejectStaleVersionAndRecordOnlySuccessfulActions() throws Exception {
        isolated(() -> {
            var queue = service.queue("posts", "PENDING", "TECH", "航线", 1, 15);
            assertThat(queue.pending()).isEqualTo(1);
            assertThat(queue.items()).hasSize(1);
            assertThat(queue.toString()).doesNotContain("不公开的姓名");
            assertThat(service.queue("posts", "", "", "%", 1, 15).total()).isZero();
            assertThatThrownBy(() -> apply(post, "REJECT", 1, null, " ")).isInstanceOf(IllegalArgumentException.class);
            assertThat(apply(post, "APPROVE", 1, null, "").ok()).isTrue();
            assertThatThrownBy(() -> apply(post, "REJECT", 1, null, "已处理")).isInstanceOf(OpsException.class);
            apply(post, "PIN", 2, true, null);
            apply(post, "RECOMMEND", 3, true, null);
            assertThat(service.queue("posts", "PIN", "", "", 1, 1).total()).isOne();
            apply(post, "HIDE", 4, null, "请补充材料");
            var hidden = service.detail(post, 1, 10);
            assertThat(hidden.post().status()).isEqualTo("HIDDEN");
            assertThat(hidden.post().reason()).isEqualTo("请补充材料");
            assertThat(hidden.post().pinned() || hidden.post().recommended()).isFalse();
            assertThat(hidden.history()).extracting(Change::action).containsExactly("HIDE", "RECOMMEND", "PIN", "APPROVE");
            apply(post, "APPROVE", 5, null, null);
            assertThat(service.detail(post, 1, 10).post().reason()).isEmpty();
            assertThat(jdbc.queryForList("""
                    SELECT kind FROM circle_notice WHERE post_id=? AND recipient_id=? AND actor_id IS NULL AND read_at IS NULL
                    """, String.class, post, owner)).containsExactlyInAnyOrder("APPROVE", "APPROVE", "HIDE");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM circle_notice", Integer.class)).isEqualTo(3);
        });
    }

    @Test void moderationIsScopedToCircleAndReportEvidenceSurvives() throws Exception {
        isolated(() -> {
            apply(post, "APPROVE", 1, null, null);
            jdbc.update("INSERT INTO circle_comment(id,post_id,owner_id,body) VALUES (?,?,?,'评论')", comment, post, peer);
            jdbc.update("""
                    INSERT INTO circle_report(id,reporter_id,target_id,target_type,post_id,comment_id,excerpt,reason)
                    VALUES (?,?,?,'COMMENT',?,?,'原始片段','违规内容')
                    """, report, owner, peer, post, comment);
            assertThat(service.queue("reports", "OPEN", "", "违规", 1, 15).reported()).isEqualTo(1);
            apply(comment, "HIDE_COMMENT", 1, true, null);
            assertThat(service.detail(post, 1, 15).items().getFirst().hidden()).isTrue();
            apply(peer, "BAN", 0, true, "违规内容");
            var page = service.queue("reports", "", "", "", 1, 15);
            Report row = (Report) page.items().getFirst();
            assertThat(row.target().banned()).isTrue();
            assertThat(row.commentHidden()).isTrue();
            assertThat(row.excerpt()).isEqualTo("原始片段");
            assertThat(service.queue("users", "BANNED", "", "", 1, 15).total()).isOne();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_user WHERE status='ACTIVE'", Integer.class)).isEqualTo(2);
            apply(report, "RESOLVE", 1, null, "已隐藏评论");
            assertThatThrownBy(() -> apply(report, "RESOLVE", 2, null, "二次处理")).isInstanceOf(OpsException.class);
            assertThat(service.queue("reports", "", "", "", 1, 15).reported()).isZero();
            apply(comment, "HIDE_COMMENT", 2, false, null);
            apply(peer, "BAN", 1, false, null);
            assertThat(service.queue("users", "NORMAL", "", "", 1, 1).hasMore()).isTrue();
            assertThat(jdbc.queryForObject("""
                    SELECT count(*) FROM circle_notice WHERE kind='BAN' AND recipient_id=? AND post_id IS NULL
                    """, Integer.class, peer)).isEqualTo(2);
            assertThat(jdbc.queryForObject("""
                    SELECT body FROM circle_notice WHERE kind='RESOLVE' AND recipient_id=? AND post_id IS NULL
                    """, String.class, owner)).doesNotContain("原始片段", "违规内容", "平台运营", "已隐藏评论");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM circle_notice WHERE actor_id IS NOT NULL", Integer.class)).isZero();
        });
    }

    @Test void disabledCategoryExpiredPostAndBannedAuthorCannotGoLive() throws Exception {
        isolated(() -> {
            moderation.apply(new Command("TECH", "CATEGORY", 1, false, "", "技术问答"), mod, "平台运营");
            assertThat(service.queue("categories", "", "", "", 1, 15).categories()).anyMatch(
                    c -> c.label().equals("技术问答") && !c.enabled() && c.posts()==1);
            assertThatThrownBy(() -> apply(post, "APPROVE", 1, null, null)).isInstanceOf(OpsException.class);
            moderation.apply(new Command("TECH", "CATEGORY", 2, true, "", "技术问答"), mod, "平台运营");
            apply(owner, "BAN", 0, true, "暂时禁言");
            assertThatThrownBy(() -> apply(post, "APPROVE", 1, null, null)).isInstanceOf(OpsException.class);
            apply(owner, "BAN", 1, false, null);
            jdbc.execute("UPDATE circle_post SET expires_at=now()");
            assertThat(service.queue("posts", "EXPIRED", "", "", 1, 15).total()).isOne();
            assertThatThrownBy(() -> apply(post, "APPROVE", 1, null, null)).isInstanceOf(OpsException.class);
            assertThatThrownBy(() -> service.queue("posts", "x", "", "", 1, 15)).isInstanceOf(IllegalArgumentException.class);
            jdbc.execute("UPDATE circle_post SET expires_at=null");
            apply(post, "REJECT", 1, null, "请修改标题");
            assertThat(service.detail(post, 1, 10).post().status()).isEqualTo("REJECTED");
            assertThat(jdbc.queryForList("SELECT kind FROM circle_notice WHERE post_id=?", String.class, post))
                    .containsExactly("REJECT");
        });
    }
}
