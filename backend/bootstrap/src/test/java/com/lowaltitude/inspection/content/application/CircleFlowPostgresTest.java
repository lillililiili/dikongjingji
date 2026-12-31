package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.Circle.*;
import static com.lowaltitude.inspection.content.application.CircleIdentityFixture.*;
import static org.assertj.core.api.Assertions.*;

import java.util.List;
import java.util.UUID;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowaltitude.inspection.content.application.CircleIdentity.Actor;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;

@EnabledIfEnvironmentVariable(named="INSPECTION_E2E_JDBC_URL",matches="jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class CircleFlowPostgresTest {
    private static final Filter ALL=new Filter("ALL","ALL","LATEST","ALL","");
    private final ObjectMapper mapper=new ObjectMapper().findAndRegisterModules();
    private CircleReader read;
    private CircleWriter write;
    private CircleOpsModeration ops;
    private Actor pilot,customer,other;
    private final UUID operator=UUID.randomUUID();

    private void setup(JdbcTemplate db) {
        var ids=new CircleIdentity(db);
        pilot=ids.require(auth(account(db,true)),"PILOT");
        customer=ids.require(auth(account(db,false)),"CUSTOMER");
        other=ids.require(auth(account(db,false)),"CUSTOMER");
        var jdbc=JdbcClient.create(db);
        var proxy=new org.springframework.aop.framework.ProxyFactory(new CircleReader(jdbc,true,true,true));
        proxy.setProxyTargetClass(true);
        read=(CircleReader) proxy.getProxy();
        write=new CircleWriter(jdbc,read,new CircleMedia(db),body->body.contains("禁止词"),mapper,true);
        ops=new CircleOpsModeration(jdbc);
    }

    private Save draft(String title) {
        return new Save(null,null,"TECH",title,"试飞记录","ALL",List.of(),"","面议","周末",null);
    }
    private EditProfile profile(String name,int version,boolean confirmed) {
        return new EditProfile(name,"","介绍","370100",List.of("航拍","测绘"),"全画幅相机",List.of(),version,confirmed);
    }
    private void moderate(Post post,String action,String reason) {
        ops.apply(new CircleOpsViews.Command(post.id().toString(),action,post.version(),null,reason,null),operator,"运营");
    }
    private Post publish(String title) {
        var post=write.save(pilot,draft(title),UUID.randomUUID());
        moderate(post,"APPROVE","");
        return read.detail(null,post.id(),1,10).post();
    }
    private static Action toggle(String kind,UUID id,boolean enabled) {
        boolean person=kind.equals("BLOCK")||kind.equals("FOLLOW");
        return new Action(kind,person ? null : id,person ? id : null,null,null,null,enabled,null);
    }

    @Test
    void draftRejectionResubmissionAndReviewAreVersioned() {
        isolated(db->{
            setup(db);
            assertThat(read.feed(null,ALL,1,15).categories()).hasSize(8);
            assertThat(read.home(pilot,null,1,15).profile().version()).isZero();
            assertThat(db.queryForObject("select count(*) from circle_profile",Integer.class)).isZero();
            var key=UUID.randomUUID();
            var saved=write.save(pilot,draft("济南风景"),key);
            assertThat(saved.status()).isEqualTo("PENDING");
            assertThat(write.save(pilot,draft("济南风景"),key).id()).isEqualTo(saved.id());
            assertThatThrownBy(()->write.save(pilot,draft("其他"),key)).isInstanceOf(ContentException.class);
            assertThat(read.feed(customer,ALL,1,10).items()).isEmpty();
            assertThatThrownBy(()->read.detail(null,saved.id(),1,10)).isInstanceOf(ContentNotFoundException.class);
            assertThat(read.feed(pilot,new Filter("ALL","ALL","LATEST","MINE",""),1,15).items()).containsExactly(saved);
            moderate(saved,"REJECT","请说明测试场地");
            Post rejected=read.detail(pilot,saved.id(),1,10).post();
            assertThat(rejected.reason()).isEqualTo("请说明测试场地");
            var edit=new Save(saved.id(),rejected.version(),"SHARE","已更新","场地记录","370100",
                    List.of(),"","错误预算","错误工期",null);
            assertThatThrownBy(()->write.save(other,edit,UUID.randomUUID())).isInstanceOf(OpsException.class);
            var pending=write.save(pilot,edit,UUID.randomUUID());
            assertThat(pending.status()).isEqualTo("PENDING");
            assertThat(pending.expiresAt()).isNull();
            assertThat(pending.budget()).isEmpty();
            assertThatThrownBy(()->write.save(pilot,edit,UUID.randomUUID())).isInstanceOf(OpsException.class);
            moderate(pending,"APPROVE","");
            var visible=read.detail(customer,pending.id(),1,10).post();
            assertThat(visible.reason()).isEmpty();
            assertThat(visible.cityName()).isEqualTo("济南市");
            write.act(pilot,new Action("CLOSE",visible.id(),null,null,null,visible.version(),null,null));
            assertThatThrownBy(()->read.detail(customer,pending.id(),1,10)).isInstanceOf(ContentNotFoundException.class);
            write.act(pilot,new Action("DELETE",visible.id(),null,null,null,visible.version()+1,null,null));
            assertThatThrownBy(()->read.detail(pilot,pending.id(),1,10)).isInstanceOf(ContentNotFoundException.class);
        });
    }

    @Test
    void publicProfileRequiresConfirmationAndNoAccountLeak() {
        isolated(db->{
            setup(db);
            assertThatThrownBy(()->write.update(pilot,profile("飞友",0,false))).isInstanceOf(OpsException.class);
            assertThatThrownBy(()->write.update(pilot,profile("微 信:abc123",0,true))).isInstanceOf(OpsException.class);
            assertThatThrownBy(()->write.update(pilot,profile("微信号：abc123",0,true))).isInstanceOf(OpsException.class);
            assertThatThrownBy(()->write.save(pilot,draft("电话 １３８ ００００ ００００"),UUID.randomUUID())).isInstanceOf(OpsException.class);
            var profile=write.update(pilot,profile("泉城飞友",0,true));
            var stranger=read.home(customer,profile.userId(),1,10).profile();
            assertThat(stranger.mine()).isFalse();
            assertThat(stranger.certified()).isTrue();
            assertThat(stranger.userId()).isNotEqualTo(pilot.accountId());
            assertThat(mapper.valueToTree(stranger).toString()).doesNotContain(pilot.accountId().toString(),"organizationId","phone","accountId");
            assertThatThrownBy(()->write.update(pilot,profile("过期",0,true))).isInstanceOf(OpsException.class);
            publish("济南航拍");
            var query=new Filter("TECH","370100","HOT","ALL","全画幅");
            assertThat(read.feed(null,query,1,10).items()).hasSize(1);
            assertThatThrownBy(()->read.feed(null,new Filter("TECH","ALL","FOLLOWING","ALL",""),1,10)).isInstanceOf(ContentException.class);
            db.update("UPDATE identity_provider_pilot SET license_valid_until=current_date-1");
            assertThat(read.home(customer,profile.userId(),1,10).profile().certified()).isFalse();
            db.update("UPDATE identity_user SET status='DISABLED' WHERE id=?",pilot.accountId());
            assertThat(read.feed(null,query,1,10).items()).isEmpty();
        });
    }

    @Test
    void engagementPaginationAndBlockAreConsistentAcrossViews() {
        isolated(db->{
            setup(db);
            var post=publish("甲");
            var another=publish("乙");
            var owner=post.author().userId();
            assertThat(read.feed(customer,ALL,1,1).hasMore()).isTrue();
            assertThat(read.feed(customer,ALL,2,1).hasMore()).isFalse();
            write.act(customer,toggle("FOLLOW",owner,true));
            write.act(customer,toggle("FOLLOW",owner,true));
            write.act(customer,toggle("LIKE",post.id(),true));
            write.act(customer,toggle("LIKE",post.id(),true));
            write.act(customer,toggle("FAVORITE",post.id(),true));
            assertThat(read.people(pilot,"followers",1,10).items()).hasSize(1);
            assertThat(read.people(customer,"following",1,10).items()).hasSize(1);
            var sorted=read.feed(customer,new Filter("TECH","370100","HOT","ALL",""),1,10).items();
            assertThat(sorted.getFirst().likes()).isOne();
            assertThat(sorted.getFirst().cityName()).isEqualTo("全国");
            assertThat(read.feed(customer,new Filter("TECH","ALL","LATEST","FAVORITES",""),1,10).items()).hasSize(1);
            var key=UUID.randomUUID();
            var remark=new Reply(post.id(),null,"哪里拍的");
            var comment=write.comment(customer,remark,key);
            assertThat(write.comment(customer,remark,key)).isEqualTo(comment);
            assertThatThrownBy(()->write.comment(other,new Reply(another.id(),comment.id(),"跨帖"),UUID.randomUUID()))
                    .isInstanceOf(IllegalArgumentException.class);
            write.comment(pilot,new Reply(post.id(),comment.id(),"济南"),UUID.randomUUID());
            assertThat(read.detail(customer,post.id(),1,10).comments()).hasSize(2);
            var report=new Action("REPORT",post.id(),null,comment.id(),"内容不实",null,null,null);
            write.act(other,report);
            write.act(other,report);
            assertThat(db.queryForObject("select count(*) from circle_report where target_type='COMMENT'",Integer.class)).isOne();
            write.act(customer,toggle("BLOCK",owner,true));
            write.act(customer,toggle("BLOCK",owner,true));
            var blocked=read.people(customer,"blocked",1,10).items();
            assertThat(blocked).hasSize(1);
            assertThat(blocked.getFirst().isPilot()).isFalse();
            assertThat(blocked.getFirst().equipment()).isEmpty();
            assertThat(read.people(pilot,"followers",1,10).items()).isEmpty();
            assertThat(read.feed(customer,ALL,1,10).items()).isEmpty();
            assertThatThrownBy(()->read.detail(customer,post.id(),1,10)).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(()->read.home(customer,owner,1,10)).isInstanceOf(ContentNotFoundException.class);
            assertThat(read.detail(pilot,post.id(),1,10).comments()).hasSize(1);
            write.act(customer,toggle("BLOCK",owner,false));
            assertThat(read.detail(customer,post.id(),1,10).comments()).hasSize(2);
        });
    }

    @Test
    void inboxMarksOnlyPresentedIdsAndKeepsCommunitiesSeparate() {
        isolated(db->{
            setup(db);
            var inbox=new CircleInbox(JdbcClient.create(db),read);
            var post=publish("试拍");
            var receipt=inbox.list(pilot,1,10);
            assertThat(receipt.unread()).isOne();
            var review=receipt.notes().getFirst();
            assertThat(review.postId()).isEqualTo(post.id());
            write.act(customer,toggle("LIKE",post.id(),true));
            write.act(customer,toggle("LIKE",post.id(),true));
            assertThat(read.feed(pilot,ALL,1,10).unread()).isEqualTo(2);
            var mark=new CircleInbox.Mark(List.of(review.id()),null);
            assertThat(inbox.mark(other,mark).unread()).isZero();
            assertThat(inbox.list(pilot,1,1).unread()).isEqualTo(2);
            assertThat(inbox.mark(pilot,mark).unread()).isOne();
            assertThat(inbox.mark(pilot,mark).unread()).isOne();
            write.act(customer,toggle("LIKE",post.id(),false));
            assertThat(inbox.list(pilot,1,10).unread()).isZero();
            write.comment(customer,new Reply(post.id(),null,"拍得很好"),UUID.randomUUID());
            assertThat(inbox.list(pilot,1,10).unread()).isOne();
            write.act(pilot,new Action("DELETE",post.id(),null,null,null,post.version(),null,null));
            assertThat(inbox.list(pilot,1,10).notes()).allMatch(item->item.postId()==null);
        });
    }

    @Test
    void privateMessagesAreScopedAndReportsContainOnlyReceivedEvidence() {
        isolated(db->{
            setup(db);
            var jdbc=JdbcClient.create(db);
            var media=new CircleMedia(db,true);
            var inbox=new CircleInbox(jdbc,read);
            var dm=new CircleMessenger(jdbc,read,write,media,t->false);
            var peer=write.update(pilot,profile("飞友",0,true)).userId();
            var sender=write.update(customer,profile("客户",0,true)).userId();
            var key=UUID.randomUUID();
            var question=new CircleInbox.Send(peer,"请问擅长航拍吗？","",false);
            var first=dm.send(customer,question,key);
            assertThat(dm.send(customer,question,key)).isEqualTo(first);
            var contact=new CircleInbox.Send(peer,"微信号：circle_example","",true);
            assertThatThrownBy(()->dm.send(customer,new CircleInbox.Send(peer,contact.body(),"",false),UUID.randomUUID()))
                    .isInstanceOf(OpsException.class);
            assertThatThrownBy(()->dm.send(customer,contact,key)).isInstanceOf(ContentException.class);
            var second=dm.send(customer,contact,UUID.randomUUID());
            assertThat(inbox.list(pilot,1,10).items().getFirst().unread()).isEqualTo(2);
            assertThat(inbox.chat(pilot,sender,1,1).items().getFirst().id()).isEqualTo(second.id());
            assertThat(inbox.chat(other,sender,1,10).items()).isEmpty();
            var mark=new CircleInbox.Mark(null,List.of(first.id()));
            inbox.mark(other,mark);
            assertThat(inbox.list(pilot,1,10).unread()).isEqualTo(2);
            assertThat(inbox.mark(pilot,mark).unread()).isOne();
            assertThat(inbox.chat(customer,peer,1,10).items().getFirst().read()).isTrue();
            Action report=new Action("REPORT",null,null,null,"收到骚扰",null,null,first.id());
            assertThatThrownBy(()->write.act(other,report)).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(()->write.act(customer,report)).isInstanceOf(ContentNotFoundException.class);
            write.act(pilot,report);
            assertThat(db.queryForObject("SELECT excerpt FROM circle_report",String.class)).isEqualTo(question.body());
            write.act(pilot,toggle("BLOCK",sender,true));
            assertThat(inbox.list(customer,1,10).items()).isEmpty();
            assertThat(inbox.list(pilot,1,10).unread()).isZero();
            assertThatThrownBy(()->dm.send(customer,question,UUID.randomUUID())).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(()->inbox.chat(customer,peer,1,10)).isInstanceOf(ContentNotFoundException.class);
            write.act(pilot,toggle("BLOCK",sender,false));
            assertThat(inbox.chat(pilot,sender,1,10).items()).hasSize(2);
            assertThat(inbox.list(pilot,1,10).unread()).isOne();
            var off=new CircleReader(jdbc,true,false,false);
            assertThat(new CircleInbox(jdbc,off).list(pilot,1,10).items()).isEmpty();
            assertThatThrownBy(()->new CircleMessenger(jdbc,off,write,media,t->false).send(customer,question,UUID.randomUUID()))
                    .isInstanceOf(ContentNotFoundException.class);
        });
    }

    @Test
    void expiredHiddenBannedAndDisabledCategoriesAreNotReachable() {
        isolated(db->{
            setup(db);
            var post=publish("实训");
            db.update("UPDATE circle_category SET enabled=false WHERE code='TECH'");
            assertThat(read.feed(null,ALL,1,15).items()).isEmpty();
            assertThatThrownBy(()->read.detail(other,post.id(),1,10)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_category SET enabled=true WHERE code='TECH'");
            moderate(post,"HIDE","信息待复核");
            assertThat(read.home(other,post.author().userId(),1,15).items()).isEmpty();
            var second=publish("设备");
            db.update("UPDATE circle_profile SET banned=true WHERE id=?",post.author().userId());
            assertThatThrownBy(()->write.save(pilot,draft("不能发"),UUID.randomUUID())).isInstanceOf(OpsException.class);
            assertThat(read.feed(null,ALL,1,15).items()).isEmpty();
            db.update("UPDATE circle_profile SET banned=false");
            db.update("UPDATE circle_post SET expires_at=now()-interval '1 day' WHERE id=?",second.id());
            assertThat(read.detail(pilot,second.id(),1,10).post().status()).isEqualTo("EXPIRED");
            assertThat(read.feed(other,ALL,1,10).items()).isEmpty();
        });
    }
}
