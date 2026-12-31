package com.lowaltitude.inspection.activity.application.contest;

import static com.lowaltitude.inspection.activity.application.contest.ContestRules.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.mock;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.lowaltitude.inspection.notification.application.ContestNotices;
import com.lowaltitude.inspection.ops.OpsActor;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.transaction.support.TransactionTemplate;

@EnabledIfEnvironmentVariable(named="INSPECTION_E2E_JDBC_URL",matches=".+")
class ContestPostgresTest {
    private final UUID actor=UUID.randomUUID(), customer=UUID.randomUUID(), other=UUID.randomUUID();
    private final UUID event=UUID.randomUUID(), session=UUID.randomUUID();
    private JdbcTemplate db;
    private TransactionTemplate tx;
    private ContestCatalog catalog;
    private ContestActions actions;
    private ContestRecords records;
    private ContestAwards awards;

    @BeforeEach
    void init(){
        var source=new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"),System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        db=new JdbcTemplate(source);
        assertThat(db.queryForObject("select current_database()",String.class)).matches("inspection_e2e(_[a-z0-9_]+)?");
        tx=new TransactionTemplate(new DataSourceTransactionManager(source));
        var notices=mock(ContestNotices.class);
        catalog=new ContestCatalog(db,"mp.weixin.qq.com");
        awards=new ContestAwards(db,notices,actor.toString());
        records=new ContestRecords(db,catalog,awards,notices);
        actions=new ContestActions(db,catalog,records,awards);
    }
    private ObjectNode prepare(boolean review){
        for(var id:new UUID[]{actor,customer,other}) db.update("""
              insert into identity_user(id,login_name,display_name,password_hash) values(?,?,'测试用户','disabled')
              """,id,"ct"+id.toString().substring(0,16));
        UUID org=UUID.randomUUID();
        db.update("""
             insert into identity_organization(id,organization_code,organization_name,organization_type,listing_suspended)
              values(?,?,'试验主办方','PROVIDER',false)
             """,org,"ct"+event.toString().substring(0,12));
        db.update("""
             insert into platform_city(city_code,city_name,city_pinyin,city_initials,province_code,province_name,
               province_pinyin,province_initials,service_status)
             values ('990177','赛务测试市','ceshi','cs','990000','赛务测试省','ceshi','cs','OPEN')
             """);
        db.update("""
            insert into activity(id,organizer_id,type,title,city_code,venue_name,venue_address,price_mode)
             values(?,?,'CONTEST','隔离赛事','990177','赛场','测试地址','FREE')
             """,event,org);
        var form=defaults().put("size",2).put("certEnabled",true).put("review",review).put("dedicated",true)
                .put("version",0).put("activityVersion",0).put("requestId",UUID.randomUUID().toString())
                .put("activityId",event.toString());
        form.putArray("fields").add("姓名").add("学校");
        catalog.change(new OpsActor(actor,"平台测试"),form,false);
        db.update("update activity set status='PUBLISHED',first_published_at=now() where id=?",event);
        db.update("""
            insert into activity_session(id,activity_id,starts_at,ends_at,check_in_opens_at,enrollment_closes_at,capacity)
            values(?,?,now()+interval '2 hours',now()+interval '3 hours',now()-interval '1 hour',now()+interval '1 hour',2)
            """,session,event);
        var request=command(null).put("team","测试队").put("group","公开组").put("consent",true)
                .put("guardianConfirmed",true).put("noticeVersion",0).put("revision",1);
        var players=request.putArray("members");
        players.addObject().put("name","甲").put("school","一校").put("minor",true);
        players.addObject().put("name","乙").put("school","二校");
        return request;
    }

    private ObjectNode command(ObjectNode previous){
        var data=JSON.createObjectNode().put("requestId",UUID.randomUUID().toString())
                .put("activityId",event.toString()).put("sessionId",session.toString());
        if(previous!=null)data.put("id",previous.get("id").asText()).put("version",previous.get("version").asInt());
        return data;
    }
    private int used(){return db.queryForObject("select enrolled_count from activity_session where id=?",Integer.class,session);}
    @Test
    void reviewSupplementAttendancePublicationAndWithdrawal(){
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            var request=prepare(true);
            var first=actions.execute(customer,"signup",request,false);
            assertThat(actions.execute(customer,"signup",request,false)).isEqualTo(first);
            assertThat(used()).isEqualTo(2);
            var back=actions.execute(actor,"return",command(first).put("reason","补学校"),true);
            var submitted=actions.execute(customer,"signup",request.setAll(command(back)),false);
            assertThat(used()).isEqualTo(2);
            var approved=actions.execute(actor,"approve",command(submitted).put("qualified",true)
                    .put("court","赛场").put("slot","10:00"),true);
            assertThat(approved.has("code")).isFalse();
            var entry=id(approved,"id");
            assertThatThrownBy(()->records.one(entry,other,false)).hasMessage("CONTEST_MISSING");
            var proof=records.one(entry,customer,false).get("code").asText();
            var gate=command(approved).put("code",proof);
            gate.putArray("present").add(1);
            var checked=actions.execute(actor,"check",gate,true);
            var posted=actions.execute(actor,"publish",command(checked).put("revision",1)
                    .put("award","一等奖").put("score","98"),true);
            assertThat(posted.get("certs").size()).isOne();
            var cert=(ObjectNode)posted.get("certs").get(0);
            assertThat(cert.get("name").asText()).isEqualTo("乙");
            assertThatThrownBy(()->awards.export(other,false,cert)).hasMessage("CONTEST_MISSING");
            assertThat(awards.export(customer,false,cert).get("card")).isEqualTo(cert);
            actions.execute(actor,"revoke",command(posted).put("reason","更正"),true);
            assertThatThrownBy(()->awards.export(customer,false,cert)).hasMessage("CONTEST_MISSING");
        });
    }

    @Test
    void autoApprovalAndDeadlineReleaseExactlyOnce(){
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            var eventForm=prepare(false);
            var admitted=actions.execute(customer,"signup",eventForm,false);
            assertThat(admitted.path("code").asText()).hasSize(8);
            var back=actions.execute(actor,"return",command(admitted).put("reason","补充"),true);
            assertThat(records.one(id(back,"id"),customer,false).has("code")).isFalse();
            assertThat(used()).isEqualTo(2);
            db.update("update activity_session set enrollment_closes_at=now()-interval '30 seconds' where id=?",session);
            records.expire();
            records.expire();
            assertThat(used()).isZero();
            assertThat(records.one(id(back,"id"),customer,false).get("status").asText()).isEqualTo("已取消");
        });
    }

    @Test
    void independentSwitchesDoNotBlockCancellationOrRevocation(){
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            var first=prepare(true);
            var admission=actions.execute(customer,"signup",first,false);
            org.springframework.test.util.ReflectionTestUtils.setField(catalog,"signupEnabled",false);
            assertThat(catalog.read(event,null,false).path("accepting").asBoolean()).isFalse();
            actions.execute(customer,"withdraw",command(admission),false);
            assertThat(used()).isZero();
            assertThatThrownBy(()->actions.execute(other,"signup",first,false)).hasMessage("CONTEST_CLOSED");
            var form=command(null).put("revision",1).put("verified",true).put("name","甲")
                    .put("school","学校").put("award","一等奖");
            var award=actions.execute(actor,"quick",form,true);
            var cert=(ObjectNode)award.path("certs").get(0);
            org.springframework.test.util.ReflectionTestUtils.setField(awards,"issueEnabled",false);
            assertThatThrownBy(()->actions.execute(actor,"quick",form.put("requestId",UUID.randomUUID().toString()),true))
                    .hasMessage("CONTEST_STATE");
            assertThat(awards.export(actor,true,cert).has("card")).isTrue();
            org.springframework.test.util.ReflectionTestUtils.setField(awards,"exportEnabled",false);
            assertThatThrownBy(()->awards.export(actor,true,cert)).hasMessage("CONTEST_STATE");
            actions.execute(actor,"revoke",command(award).put("reason","核实撤回"),true);
            assertThat(awards.one(id(award,"id"),actor,true).has("revokedNumber")).isTrue();
        });
    }

    @Test
    void legacyEventsDoNotPublishUnsavedEditorDefaults(){
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            prepare(true);
            db.update("delete from activity_contest where activity_id=?",event);
            db.update("update activity set contest_size=null where id=?",event);
            var data=catalog.read(event,"990177",false);
            assertThat(data.path("native").asBoolean()).isTrue();
            assertThat(data.path("awards").isEmpty()).isTrue();
            assertThat(data.path("groups").isEmpty()).isTrue();
        });
    }

    @Test
    void validateBatchHeadersAndReplayOnlyTheOriginalReceipt(){
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            prepare(true);
            var form=command(null).put("revision",1).put("verified",true);
            form.putArray("rows").addObject().put("name","测试选手").put("school","学校").put("award","一等奖");
            form.putArray("headers").add("姓名").add("姓名").add("奖项");
            assertThatThrownBy(()->actions.execute(actor,"batch",form,true)).hasMessage("CONTEST_INVALID");
            form.putArray("headers").add("学校").add("姓名").add("奖项");
            var issued=actions.execute(actor,"batch",form,true);
            assertThat(issued.get("items").size()).isOne();
            assertThat(actions.execute(actor,"batch",form,true)).isEqualTo(issued);
            var claim=command(null).put("claim",issued.path("items").get(0).path("claim").asText()).put("authorized",true);
            org.springframework.test.util.ReflectionTestUtils.setField(awards,"claimEnabled",false);
            assertThatThrownBy(()->actions.execute(customer,"claim",claim,false)).hasMessage("CONTEST_STATE");
            org.springframework.test.util.ReflectionTestUtils.setField(awards,"claimEnabled",true);
            assertThat(actions.execute(customer,"claim",claim,false).path("claimed").asBoolean()).isTrue();
        });
    }

    @Test
    void offlineIssuerPermissionAndOneTimeClaim(){
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            prepare(true);
            var form=command(null).put("revision",1).put("verified",true).put("name","选手")
                    .put("school","学校").put("award","一等奖");
            assertThatThrownBy(()->actions.execute(other,"quick",form,true)).isInstanceOf(AccessDeniedException.class);
            var issued=actions.execute(actor,"quick",form,true);
            var claim=command(null).put("claim",issued.get("claim").asText()).put("authorized",true);
            assertThat(actions.execute(customer,"claim",claim,false).has("claim")).isFalse();
            assertThatThrownBy(()->actions.execute(other,"claim",claim,false)).hasMessage("CONTEST_MISSING");
            actions.execute(actor,"revoke",command(issued).put("reason","已核对撤回"),true);
            assertThat(awards.one(id(issued,"id"),customer,false).path("certs").size()).isZero();
        });
    }

    @Test
    void interruptedRendererQueueReturnsRetryableStatusAndLeavesInterruptSet() {
        var controller = new ContestController(null,null,null,null,null);
        Thread.currentThread().interrupt();
        try {
            var busy = controller.published(UUID.randomUUID(),1);
            assertThat(busy.getStatusCode().value()).isEqualTo(503);
            assertThat(busy.getHeaders().getFirst("Retry-After")).isEqualTo("1");
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
        } finally {
            Thread.interrupted();
        }
    }

    @Test
    void publishedRulePagesAreOptInAndWithdrawalAlsoBlocksRenderedImages() {
        byte[] pdf=twoPageRules();
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            prepare(true);
            var controller=new ContestController(null,catalog,db,null,awards);
            var file=UUID.randomUUID();
            db.update("insert into activity_contest_file(id,operator_id,media_type,document) values(?,?,'application/pdf',?)",
                    file,actor,pdf);
            assertThatThrownBy(()->controller.published(file,1)).hasMessage("CONTEST_MISSING");
            var form=catalog.read(event,null,true);
            form.put("rules",FILES+file).put("activityId",event.toString()).put("requestId",UUID.randomUUID().toString());
            catalog.change(new OpsActor(actor,"平台测试"),form,false);
            var response=(java.util.Map<?,?>)controller.event(event,"990177",true).getBody();
            var pages=((ObjectNode)response.get("event")).path("pages");
            assertThat(pages.size()).isEqualTo(2);
            assertThat(pages.get(1).path("src").asText()).isEqualTo(FILES+file+"?page=2");
            var detail=(java.util.Map<?,?>)controller.event(event,"990177",false).getBody();
            assertThat(((ObjectNode)detail.get("event")).path("pages").size()).isZero();
            var jpeg=controller.published(file,2);
            assertThat(jpeg.getHeaders().getContentType()).isEqualTo(org.springframework.http.MediaType.IMAGE_JPEG);
            assertThat(jpeg.getHeaders().getCacheControl()).contains("no-store");
            try {
                var image=javax.imageio.ImageIO.read(jpeg.getBody().getInputStream());
                assertThat(image.getWidth()).isGreaterThan(image.getHeight()).isLessThanOrEqualTo(1600);
                assertThat(controller.published(file,null).getBody().getContentAsByteArray()).isEqualTo(pdf);
            } catch (java.io.IOException e) {
                throw new AssertionError(e);
            }
            assertThatThrownBy(()->controller.published(file,0)).hasMessage("CONTEST_MISSING");
            assertThatThrownBy(()->controller.published(file,3)).hasMessage("CONTEST_MISSING");
            db.update("update activity set status='OFFLINE' where id=?",event);
            assertThatThrownBy(()->controller.published(file,2)).hasMessage("CONTEST_MISSING");
            assertThatThrownBy(()->controller.published(file,null)).hasMessage("CONTEST_MISSING");
        });
    }

    private static byte[] twoPageRules() {
        try (var doc=new org.apache.pdfbox.pdmodel.PDDocument()) {
            doc.addPage(new org.apache.pdfbox.pdmodel.PDPage());
            var second=new org.apache.pdfbox.pdmodel.PDPage();
            second.setRotation(90);
            doc.addPage(second);
            var data=new java.io.ByteArrayOutputStream();
            doc.save(data);
            return data.toByteArray();
        } catch (java.io.IOException e) {
            throw new AssertionError(e);
        }
    }
}
