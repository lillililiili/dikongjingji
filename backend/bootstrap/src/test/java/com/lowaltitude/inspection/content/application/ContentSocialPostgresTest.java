package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.ContentSocial.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoMapper;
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
class ContentSocialPostgresTest {
    private static final String CITY = "370500";
    private final UUID owner = UUID.randomUUID(), guest = UUID.randomUUID(), moderator = UUID.randomUUID();
    private final UUID article = UUID.randomUUID(), other = UUID.randomUUID();
    private JdbcTemplate jdbc;
    private ContentSocialService works;
    private ContentSocialNotifications notices;
    private ContentSocialModeration ops;

    private void isolated(Runnable test) throws Exception {
        var source = new DriverManagerDataSource(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        jdbc = new JdbcTemplate(source);
        String migration = new ClassPathResource("db/migration/content/V026__content_social.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(status -> {
            status.setRollbackOnly();
            assertThat(jdbc.queryForObject("SELECT current_database()", String.class)).startsWith("inspection_e2e_");
            String schema = "social_" + UUID.randomUUID().toString().replace("-", "");
            jdbc.execute("CREATE SCHEMA " + schema);
            jdbc.execute("SET LOCAL search_path TO " + schema);
            for (String table : List.of("identity_user","identity_organization","content_article","content_user_profile",
                    "content_video_like","content_video_comment","content_knowledge_read","content_knowledge_like","content_follow")) {
                jdbc.execute("CREATE TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)");
            }
            for (UUID user : List.of(owner, guest, moderator)) {
                jdbc.update("INSERT INTO identity_user(id,login_name,display_name,password_hash) VALUES(?,?,?,?)",
                        user, user.toString(), "私密登录名", "!");
                jdbc.update("INSERT INTO content_user_profile(account_id,nickname) VALUES(?,?)", user, "同名用户");
            }
            // 迁移前的历史作者和上线后的新作者走同一身份映射。
            article(article, owner, CITY);
            jdbc.execute(migration);
            article(other, guest, CITY);
            var db = JdbcClient.create(jdbc);
            works = new ContentSocialService(db, text -> text.contains("禁止词"));
            notices = new ContentSocialNotifications(db);
            ops = new ContentSocialModeration(db);
            test.run();
        });
    }

    private void article(UUID id, UUID author, String city) {
        jdbc.update("""
                INSERT INTO content_article(id,kind,title,author_kind,author_name,author_account_id,city_code,status,published_at)
                VALUES(?,'KNOWLEDGE','作品','USER','公开署名',?,?,'PUBLISHED',now())
                """, id, author, city);
    }

    @Test
    void sameNamesNeverMergeAndPrivateAccountsStayPrivate() throws Exception {
        isolated(() -> {
            UUID next = UUID.randomUUID();
            article(next, owner, null);
            var author = works.author(null, article, CITY, 1);
            assertThat(author.authorId()).isNotIn(owner, guest, works.author(null, other, CITY, 1).authorId());
            assertThat(works.author(null, next, CITY, 1).authorId()).isEqualTo(author.authorId());
            assertThat(author.total()).isEqualTo(2);
            assertThatThrownBy(() -> works.follow(owner, new Follow(article,CITY,true))).isInstanceOf(IllegalArgumentException.class);
            assertThat(works.follow(guest, new Follow(article,CITY,true)).fans()).isOne();
            assertThat(works.follow(guest, new Follow(article,CITY,true)).fans()).isOne();
            assertThat(notices.list(owner,1,30).unread()).isOne();
            assertThat(works.stats(guest, List.of(article,other),CITY).items().get(article).following()).isTrue();
            assertThat(works.follow(guest,new Follow(article,CITY,false)).fans()).isZero();
            assertThat(notices.list(owner,1,30).unread()).isZero();
            assertThatThrownBy(() -> works.author(guest,article,"370100",1)).isInstanceOf(ContentNotFoundException.class);
            assertThat(works.author(guest,next,"370100",1).total()).isOne();
        });
    }

    @Test
    void idempotentCommentReplyAndLikeReceiptsAreScopedAndBounded() throws Exception {
        isolated(() -> {
            var key = UUID.randomUUID();
            var input = new Post(article,CITY,"用户问题",null,key);
            var first = works.post(guest,input);
            assertThat(works.post(guest,input).commentId()).isEqualTo(first.commentId());
            assertThatThrownBy(() -> works.post(guest,new Post(article,CITY,"更改",null,key)))
                    .isInstanceOf(ContentException.class);
            var id = notices.list(owner,1,10).items().getFirst().id();
            assertThatThrownBy(() -> notices.read(guest,List.of(id))).isInstanceOf(ContentNotFoundException.class);
            var like = new Like(article,CITY,first.commentId(),true);
            assertThat(works.like(owner,like).likeCount()).isOne();
            assertThat(works.like(owner,like).likeCount()).isOne();
            assertThatThrownBy(() -> works.post(guest,new Post(other,CITY,"跨文章",first.commentId(),UUID.randomUUID())))
                    .isInstanceOf(ContentNotFoundException.class);
            var reply = works.post(owner,new Post(article,CITY,"作者回复",first.commentId(),UUID.randomUUID()));
            assertThat(reply.byAuthor()).isTrue();
            assertThat(reply.replyTo()).isEqualTo("同名用户");
            assertThat(notices.list(guest,1,10).unread()).isEqualTo(2);
            jdbc.update("INSERT INTO content_knowledge_like(article_id,account_id,liked_at) VALUES(?,?,now())",article,guest);
            assertThat(notices.read(owner,List.of(id)).unread()).isOne();
            assertThat(notices.read(owner,List.of(id)).unread()).isOne();
            assertThat(works.like(owner,new Like(article,CITY,first.commentId(),false)).likeCount()).isZero();
            assertThat(notices.list(guest,1,10).unread()).isOne();
        });
    }

    @Test
    void reportClosureNeverHidesAndHiddenThreadIsUnavailableUntilRestored() throws Exception {
        isolated(() -> {
            var item = works.post(guest,new Post(article,CITY,"原评",null,UUID.randomUUID()));
            works.post(owner,new Post(article,CITY,"回复",item.commentId(),UUID.randomUUID()));
            var report = new Report(article,CITY,item.commentId(),"AD_SPAM");
            works.report(owner,report);
            works.report(owner,report);
            var queue = ops.list(1,20,"","","");
            assertThat(queue.pendingCount()).isOne();
            assertThat(ops.list(1,20,"pending","广告","comment").total()).isOne();
            assertThat(ops.list(1,20,"comments","作品","visible").total()).isEqualTo(2);
            assertThat(ops.list(1,20,"comments","回复","visible").items().getFirst().authorKind()).isEqualTo("USER");
            assertThat(ops.list(1,20,"closed","","work").items()).isEmpty();
            assertThatThrownBy(() -> ops.list(1,20,"invalid","","")).isInstanceOf(IllegalArgumentException.class);
            var ticket = queue.items().getFirst();
            ops.moderate(moderator,new Action(ticket.id(),"close",ticket.version()));
            assertThat(works.comments(null,article,CITY,1).total()).isEqualTo(2);
            var row = queue.items().stream().filter(x -> x.type().equals("COMMENT")
                    && x.commentId().equals(item.commentId())).findFirst().orElseThrow();
            var hide = new Action(row.id(),"hide",row.version());
            ops.moderate(moderator,hide);
            assertThatThrownBy(() -> ops.moderate(moderator,hide)).isInstanceOf(IllegalArgumentException.class);
            assertThat(ops.list(1,20,"closed","原评","hidden").total()).isOne();
            assertThat(works.comments(null,article,CITY,1).items()).isEmpty();
            assertThat(notices.list(owner,1,20).unread()).isZero();
            assertThat(notices.list(guest,1,20).unread()).isZero();
            assertThatThrownBy(() -> works.like(owner,new Like(article,CITY,item.commentId(),true)))
                    .isInstanceOf(ContentNotFoundException.class);
            ops.moderate(moderator,new Action(row.id(),"restore",row.version()+1));
            assertThat(works.comments(null,article,CITY,1).total()).isEqualTo(2);
            ops.moderate(moderator,new Action(row.id(),"disable-comments",row.threadVersion()));
            assertThat(works.comments(null,article,CITY,1).enabled()).isFalse();
            assertThat(notices.list(owner,1,20).total()).isZero();
            assertThatThrownBy(() -> works.post(guest,new Post(article,CITY,"新评论",null,UUID.randomUUID())))
                    .isInstanceOf(ContentNotFoundException.class);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM content_social_audit",Long.class)).isEqualTo(4);
        });
    }

    @Test
    void privateHideRateLimitAndWithdrawalDoNotExposeOldBodiesOrTargetIds() throws Exception {
        isolated(() -> {
            assertThatThrownBy(() -> works.post(guest,new Post(article,CITY,"禁止词",null,UUID.randomUUID())))
                    .isInstanceOf(ContentException.class);
            for (int i=0; i<3; i++) works.post(guest,new Post(article,CITY,"评论"+i,null,UUID.randomUUID()));
            assertThatThrownBy(() -> works.post(guest,new Post(article,CITY,"第四条",null,UUID.randomUUID())))
                    .isInstanceOf(ContentException.class);
            works.hide(guest,new Hide(article,CITY,true));
            assertThat(works.stats(guest,List.of(article),CITY).items().get(article).hidden()).isTrue();
            assertThat(works.stats(owner,List.of(article),CITY).items().get(article).hidden()).isFalse();
            assertThat(works.comments(owner,article,CITY,1).total()).isEqualTo(3);
            works.hide(guest,new Hide(article,CITY,false));
            jdbc.update("UPDATE content_article SET status='OFFLINE' WHERE id=?",article);
            assertThat(works.stats(owner,List.of(article),CITY).items()).isEmpty();
            assertThat(notices.list(owner,1,1).items()).isEmpty();
            assertThat(notices.list(owner,1,1).unread()).isZero();
            assertThatThrownBy(() -> works.comments(guest,article,CITY,1)).isInstanceOf(ContentNotFoundException.class);
        });
    }

    @Test
    void personalAndOrganizationFollowsShareVideoPagingButNeverCrossAccountsOrCities() throws Exception {
        isolated(() -> {
            UUID video = UUID.randomUUID(), institution = UUID.randomUUID(), official = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO identity_organization(id,organization_code,organization_name,organization_type)
                    VALUES(?,?,'试验机构','PROVIDER')
                    """, institution,institution.toString());
            jdbc.update("""
                    INSERT INTO content_article(id,kind,title,author_kind,author_name,author_account_id,city_code,status,
                            published_at,video_orientation,video_duration_seconds,video_rank)
                    VALUES(?,'VIDEO','个人短片','USER','匿名',?,?,'PUBLISHED',now(),'LANDSCAPE',60,1)
                    """,video,owner,CITY);
            jdbc.update("""
                    INSERT INTO content_article(id,kind,title,author_kind,author_name,author_org_id,city_code,status,
                            published_at,video_orientation,video_duration_seconds,video_rank)
                    VALUES(?,'VIDEO','机构短片','PROVIDER','试验机构',?,?,'PUBLISHED',now(),'LANDSCAPE',60,2)
                    """,official,institution,CITY);
            var env = new org.apache.ibatis.mapping.Environment("isolated",
                    new org.mybatis.spring.transaction.SpringManagedTransactionFactory(),jdbc.getDataSource());
            var config = new org.apache.ibatis.session.Configuration(env);
            config.setMapUnderscoreToCamelCase(true);
            config.setLocalCacheScope(org.apache.ibatis.session.LocalCacheScope.STATEMENT);
            config.addMapper(ContentVideoMapper.class);
            var factory = new org.apache.ibatis.session.SqlSessionFactoryBuilder().build(config);
            var videos = new org.mybatis.spring.SqlSessionTemplate(factory).getMapper(ContentVideoMapper.class);
            var now = java.time.OffsetDateTime.now().plusMinutes(1);
            assertThat(videos.hasFollowedAuthors(guest)).isFalse();
            works.follow(guest,new Follow(article,CITY,true));
            assertThat(videos.hasFollowedAuthors(guest)).isTrue();
            assertThat(videos.findVideo(video,CITY,now,guest).followingAuthor()).isTrue();
            assertThat(videos.findVideo(video,CITY,now,moderator).followingAuthor()).isFalse();
            assertThat(videos.findVideo(video,CITY,now,null).followingAuthor()).isFalse();
            assertThat(videos.findStream("370100",now,guest,guest,null,null,null,false,5)).isEmpty();
            jdbc.update("INSERT INTO content_follow(account_id,organization_id) VALUES(?,?)",guest,institution);
            assertThat(videos.findStream(CITY,now,guest,guest,null,null,null,false,5))
                    .extracting(ContentVideoMapper.VideoRow::id).containsExactly(official,video);
            assertThat(videos.findStream(CITY,now,moderator,moderator,null,null,null,false,5)).isEmpty();
            assertThat(videos.findStreamBefore(CITY,now,guest,guest,0,now,other,5))
                    .extracting(ContentVideoMapper.VideoRow::id).containsExactly(video,official);
            works.hide(guest,new Hide(video,CITY,true));
            assertThat(videos.findStream(CITY,now,guest,guest,null,null,null,false,5))
                    .extracting(ContentVideoMapper.VideoRow::id).containsExactly(official);
            works.hide(guest,new Hide(video,CITY,false));
            works.follow(guest,new Follow(video,CITY,false));
            assertThat(videos.findStream(CITY,now,guest,guest,null,null,null,false,5))
                    .extracting(ContentVideoMapper.VideoRow::id).containsExactly(official);
        });
    }

    @Test
    void cityAndPersonalHideApplyToAuthorsThreadsAndReceiptsBeforeAndAfterExpiry() throws Exception {
        isolated(() -> {
            UUID nationwide = UUID.randomUUID();
            article(nationwide,owner,null);
            works.post(guest,new Post(nationwide,CITY,"全国文章评论",null,UUID.randomUUID()));
            var newPostId = notices.list(owner,1,1).items().getFirst().id();
            assertThatThrownBy(() -> works.hide(guest,new Hide(article,"370100",true))).isInstanceOf(ContentNotFoundException.class);
            assertThat(works.stats(guest,List.of(article),CITY).items().get(article).hidden()).isFalse();
            works.hide(owner,new Hide(nationwide,CITY,true));
            assertThat(works.comments(owner,nationwide,"370100",1).enabled()).isFalse();
            assertThat(works.comments(guest,nationwide,"370100",1).total()).isOne();
            assertThat(works.author(owner,article,CITY,1).items()).extracting(Work::articleId).containsExactly(article);
            assertThat(notices.list(owner,1,20).unread()).isZero();
            assertThatThrownBy(() -> notices.read(owner,List.of(newPostId))).isInstanceOf(ContentNotFoundException.class);
            works.hide(owner,new Hide(nationwide,"370100",false));
            assertThat(notices.list(owner,1,20).unread()).isOne();
            jdbc.update("UPDATE content_article SET published_at=now()-interval '1 day', news_expires_at=now() WHERE id=?",nationwide);
            assertThat(works.stats(guest,List.of(nationwide),CITY).items()).isEmpty();
            assertThat(notices.list(owner,1,20).unread()).isZero();
            assertThatThrownBy(() -> works.author(owner,nationwide,CITY,1)).isInstanceOf(ContentNotFoundException.class);
        });
    }

    @Test
    void readingManyDistinctEventsIsAtomicAndDeduplicatesRepeatedIds() throws Exception {
        isolated(() -> {
            works.post(guest,new Post(article,CITY,"A",null,UUID.randomUUID()));
            works.post(guest,new Post(article,CITY,"B",null,UUID.randomUUID()));
            works.post(owner,new Post(other,CITY,"C",null,UUID.randomUUID()));
            var visible = notices.list(owner,1,10);
            assertThat(visible.total()).isEqualTo(2);
            var a = visible.items().get(0).id();
            var b = visible.items().get(1).id();
            var foreign = notices.list(guest,1,10).items().getFirst().id();
            assertThatThrownBy(() -> notices.read(owner,List.of(a,b,foreign))).isInstanceOf(ContentNotFoundException.class);
            assertThat(notices.list(owner,1,1).unread()).isEqualTo(2);
            assertThat(notices.read(owner,List.of(a,b,a)).unread()).isZero();
            assertThat(notices.list(owner,1,10).items()).allMatch(Notice::read);
            assertThat(notices.list(guest,1,1).unread()).isOne();
        });
    }
}
