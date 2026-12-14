package com.lowaltitude.inspection.content.application.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.groups.Tuple.tuple;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.ops.ContentOpsCodes.OpsBlockType;
import com.lowaltitude.inspection.content.application.ops.ContentOpsCodes.OpsContentStatus;
import com.lowaltitude.inspection.content.application.ops.ContentOpsServiceTest.FakeStore;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.Operator;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.OpsArticleView;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.OpsTopicView;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.OpsVideoView;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;

/**
 * 批量导入（模板 07–07f）写进内容模块：按 ID 新建和更新、状态和发布时间照给的写、没带子表时原有的不动、
 * 带了空表就清空、专题条目整份替换、每个对象一条 IMPORT 改动记录。
 */
class ContentOpsServiceImportTest {

    private static final Instant NOW = Instant.parse("2026-11-30T02:00:00Z");
    private static final OffsetDateTime NOW_UTC = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final UUID EAGLE = UUID.fromString("f2000000-0000-4000-8000-000000000001");
    private static final UUID ARTICLE = UUID.fromString("e1000000-0000-4000-8000-000000000001");
    private static final UUID VIDEO = UUID.fromString("e1000000-0000-4000-8000-000000000002");
    private static final UUID TOPIC = UUID.fromString("e3000000-0000-4000-8000-000000000001");
    private static final UUID ACTIVITY = UUID.fromString("a2000000-0000-4000-8000-000000000001");
    private static final UUID VENUE = UUID.fromString("b2000000-0000-4000-8000-000000000001");
    private static final UUID DOG = UUID.fromString("c2000000-0000-4000-8000-000000000401");
    private static final String DONGYING = "370500";
    private static final String COVER = "https://media.example.com/ops-media/cover.webp";
    /** 北京时间 2026-12-06 09:00。 */
    private static final OffsetDateTime PUBLISHED = OffsetDateTime.parse("2026-12-06T09:00+08:00");
    private static final Operator OPERATOR = new Operator(UUID.fromString("90000000-0000-4000-8000-0000000000b1"),
            "平台运营（示例）");

    private final FakeStore store = new FakeStore();
    private final java.util.Set<UUID> deletedTargets = new java.util.HashSet<>();
    private final ContentOpsService service = new ContentOpsService(store, store,
            id -> Optional.ofNullable(Map.of(EAGLE, new ContentOpsPorts.Organization(EAGLE, "鹰眼智能巡检", "PROVIDER"))
                    .get(id)),
            code -> DONGYING.equals(code) ? Optional.of("东营市") : Optional.empty(),
            (productId, city) -> false,
            (type, id) -> !deletedTargets.contains(id), Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void firstImportCreatesThePublishedArticleWithItsBlocksMentionsAndAnImportRecord() {
        List<ContentImport.Written> written = service.importContent(List.of(article(ARTICLE, "A1", "PUBLISHED",
                PUBLISHED, blocks(), mentions())), List.of(), "批次 abcd1234", OPERATOR);

        assertThat(written).extracting(ContentImport.Written::kind, ContentImport.Written::reference,
                ContentImport.Written::targetId, ContentImport.Written::created)
                .containsExactly(tuple(ContentImport.Kind.ARTICLE, "A1", ARTICLE, true));
        OpsArticleView view = service.article(ARTICLE);
        assertThat(view.status()).isEqualTo(OpsContentStatus.PUBLISHED);
        assertThat(view.publishedAt()).isEqualTo(PUBLISHED.withOffsetSameInstant(ZoneOffset.UTC));
        assertThat(view.version()).isZero();
        assertThat(view.sample()).isFalse();
        assertThat(view.author().name()).isEqualTo("鹰眼智能巡检");
        // 段落按模板里的顺序号排好，FACTS 的子条目跟着它。
        assertThat(view.blocks()).extracting(block -> block.type()).containsExactly(OpsBlockType.HEADING,
                OpsBlockType.PARAGRAPH, OpsBlockType.FACTS);
        assertThat(view.blocks().get(2).items()).extracting(item -> item.title()).containsExactly("航时", "载重");
        assertThat(view.refs()).extracting(ref -> ref.refId()).containsExactly(DOG, ACTIVITY);
        assertThat(service.articleChanges(ARTICLE)).singleElement().satisfies(change -> {
            assertThat(change.action()).isEqualTo("IMPORT");
            assertThat(change.subjectType()).isEqualTo("ARTICLE");
            assertThat(change.summary()).isEqualTo("批量导入（批次 abcd1234）新建图文“园区夜巡怎么做”，状态 PUBLISHED");
        });
    }

    @Test
    void secondImportOfTheSameIdUpdatesAndKeepsChildRowsWhenTheirTablesWereNotSent() {
        service.importContent(List.of(article(ARTICLE, "A1", "PUBLISHED", PUBLISHED, blocks(), mentions())),
                List.of(), "批次 1", OPERATOR);

        List<ContentImport.Written> written = service.importContent(List.of(article(ARTICLE, "A1", "OFFLINE",
                PUBLISHED, null, null)), List.of(), "批次 2", OPERATOR);

        assertThat(written).singleElement().satisfies(item -> assertThat(item.created()).isFalse());
        OpsArticleView view = service.article(ARTICLE);
        assertThat(view.status()).isEqualTo(OpsContentStatus.OFFLINE);
        assertThat(view.version()).isEqualTo(1);
        assertThat(view.blocks()).hasSize(3);
        assertThat(view.blocks().get(2).items()).hasSize(2);
        assertThat(view.refs()).hasSize(2);
        assertThat(service.articleChanges(ARTICLE)).extracting(change -> change.summary())
                .containsExactly("批量导入（批次 2）更新图文“园区夜巡怎么做”，状态 OFFLINE",
                        "批量导入（批次 1）新建图文“园区夜巡怎么做”，状态 PUBLISHED");
    }

    @Test
    void importingBlocksDeletingLiveItemsAllowsOfflineDeleteAndBlocksReusingDeletedIds() {
        var importedArticle = article(ARTICLE, "A1", "DRAFT", null, null, null);
        service.importContent(List.of(importedArticle), List.of(topic("PUBLISHED", null)), "第一批", OPERATOR);
        assertThatThrownBy(() -> service.deleteTopic(TOPIC, 0, OPERATOR))
                .isInstanceOfSatisfying(OpsException.class,
                        failure -> assertThat(failure.error()).isEqualTo(ContentOpsError.NOT_DELETABLE));
        service.importContent(List.of(), List.of(topic("OFFLINE", null)), "第二批", OPERATOR);
        service.deleteTopic(TOPIC, 1, OPERATOR);
        assertThatThrownBy(() -> service.importContent(List.of(), List.of(topic("DRAFT", null)), "重复导入已删除专题", OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        service.deleteArticle(ARTICLE, false, 0, OPERATOR);
        assertThatThrownBy(() -> service.importContent(List.of(importedArticle), List.of(), "第三批", OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.importContent(List.of(),
                List.of(topic("DRAFT", List.of(new ContentImport.TopicItem(1, "ARTICLE", ARTICLE)))), "第四批", OPERATOR))
                .isInstanceOfSatisfying(OpsException.class,
                        failure -> assertThat(failure.error()).isEqualTo(ContentOpsError.ARTICLE_UNKNOWN));
    }

    @Test
    void importsRejectDeletedExternalLinksBeforeWriting() {
        deletedTargets.add(DOG);
        assertThatThrownBy(() -> service.importContent(
                List.of(article(ARTICLE, "A1", "DRAFT", null, null, mentions())), List.of(), "导入", OPERATOR))
                .isInstanceOfSatisfying(OpsException.class,
                        failure -> assertThat(failure.error()).isEqualTo(ContentOpsError.TARGET_DELETED));
        deletedTargets.add(VENUE);
        assertThatThrownBy(() -> service.importContent(List.of(),
                List.of(topic("DRAFT", List.of(new ContentImport.TopicItem(1, "VENUE", VENUE)))), "导入", OPERATOR))
                .isInstanceOfSatisfying(OpsException.class,
                        failure -> assertThat(failure.error()).isEqualTo(ContentOpsError.TARGET_DELETED));
        assertThat(store.changes).isEmpty();
    }

    @Test
    void anEmptyBlockOrMentionTableClearsTheExistingRows() {
        service.importContent(List.of(article(ARTICLE, "A1", "DRAFT", null, blocks(), mentions())), List.of(),
                "批次 1", OPERATOR);

        service.importContent(List.of(article(ARTICLE, "A1", "DRAFT", null, List.of(), List.of())), List.of(),
                "批次 2", OPERATOR);

        OpsArticleView view = service.article(ARTICLE);
        assertThat(view.blocks()).isEmpty();
        assertThat(view.refs()).isEmpty();
        assertThat(store.blockItems).isEmpty();
        assertThat(view.publishMissing()).contains("blocks");
    }

    @Test
    void videosGoToTheSameTableWithTheirVideoFieldsAndAVideoRecord() {
        service.importContent(List.of(new ContentImport.Article(VIDEO, "V1", "VIDEO", "机器狗夜巡实拍", "PROVIDER", EAGLE,
                "鹰眼智能巡检", false, DONGYING, COVER, "https://media.example.com/video/patrol.mp4", 95, "PORTRAIT",
                "夜间巡逻全程", List.of("夜巡", "#机器狗"), "PUBLISHED", PUBLISHED, null, List.of())), List.of(), "批次 1",
                OPERATOR);

        OpsVideoView video = service.video(VIDEO);
        assertThat(video.durationSeconds()).isEqualTo(95);
        assertThat(video.playUrl()).isEqualTo("https://media.example.com/video/patrol.mp4");
        assertThat(video.tags()).containsExactly("夜巡", "机器狗");
        assertThat(video.status()).isEqualTo(OpsContentStatus.PUBLISHED);
        assertThat(service.videoChanges(VIDEO)).singleElement()
                .satisfies(change -> assertThat(change.summary()).startsWith("批量导入（批次 1）新建视频“机器狗夜巡实拍”"));
        // 图文接口看不到视频。
        assertThatThrownBy(() -> service.article(VIDEO)).isInstanceOf(OpsException.class);
    }

    @Test
    void topicsAreUpsertedAndTheirItemsReplacedAsAWhole() {
        service.importContent(List.of(), List.of(topic("DRAFT", List.of(
                new ContentImport.TopicItem(1, "ACTIVITY", ACTIVITY),
                new ContentImport.TopicItem(2, "VENUE", VENUE)))), "批次 1", OPERATOR);

        OpsTopicView created = service.topic(TOPIC);
        assertThat(created.status()).isEqualTo(OpsContentStatus.DRAFT);
        assertThat(created.activityIds()).containsExactly(ACTIVITY);
        assertThat(created.venueIds()).containsExactly(VENUE);

        // 没带条目表：条目不动，状态改了。
        service.importContent(List.of(), List.of(topic("PUBLISHED", null)), "批次 2", OPERATOR);
        OpsTopicView kept = service.topic(TOPIC);
        assertThat(kept.status()).isEqualTo(OpsContentStatus.PUBLISHED);
        assertThat(kept.version()).isEqualTo(1);
        assertThat(kept.activityIds()).containsExactly(ACTIVITY);

        // 带了条目表：整份替换，可以挂本模块的图文。
        service.importContent(List.of(article(ARTICLE, "A1", "DRAFT", null, null, null)),
                List.of(topic("PUBLISHED", List.of(new ContentImport.TopicItem(1, "ARTICLE", ARTICLE)))), "批次 3",
                OPERATOR);
        OpsTopicView replaced = service.topic(TOPIC);
        assertThat(replaced.activityIds()).isEmpty();
        assertThat(replaced.venueIds()).isEmpty();
        assertThat(replaced.articleIds()).containsExactly(ARTICLE);
        assertThat(service.topicChanges(TOPIC)).extracting(change -> change.action())
                .containsExactly("IMPORT", "IMPORT", "IMPORT");
        assertThat(service.topicChanges(TOPIC).get(2).summary())
                .isEqualTo("批量导入（批次 1）新建专题“东营冬季低空周”，状态 DRAFT");
    }

    @Test
    void importStillGuardsTheDatabaseRules() {
        // 上线的要有发布时间。
        assertThatThrownBy(() -> service.importContent(List.of(article(ARTICLE, "A1", "PUBLISHED", null, null, null)),
                List.of(), "批次", OPERATOR)).isInstanceOf(IllegalArgumentException.class);
        // 带文字的段落不能没有文字。
        assertThatThrownBy(() -> service.importContent(List.of(article(ARTICLE, "A1", "DRAFT", null,
                List.of(new ContentImport.Block(1, "PARAGRAPH", " ", List.of())), null)), List.of(), "批次", OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        // 平台署名不能带机构。
        assertThatThrownBy(() -> service.importContent(List.of(new ContentImport.Article(ARTICLE, "A1", "KNOWLEDGE",
                "知识", "PLATFORM", EAGLE, "平台", false, null, null, null, null, null, null, List.of(), "DRAFT", null,
                null, null)), List.of(), "批次", OPERATOR)).isInstanceOf(IllegalArgumentException.class);
        // 专题条目只认活动、场馆、图文。
        assertThatThrownBy(() -> service.importContent(List.of(), List.of(topic("DRAFT",
                List.of(new ContentImport.TopicItem(1, "PRODUCT", DOG)))), "批次", OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(store.articles).isEmpty();
        assertThat(store.changes).isEmpty();
    }

    private static ContentImport.Article article(UUID id, String reference, String status, OffsetDateTime publishedAt,
                                                 List<ContentImport.Block> blocks,
                                                 List<ContentImport.Mention> mentions) {
        return new ContentImport.Article(id, reference, "CASE", "园区夜巡怎么做", "PROVIDER", EAGLE, "鹰眼智能巡检", false,
                DONGYING, COVER, null, null, null, null, List.of(), status, publishedAt, blocks, mentions);
    }

    private static List<ContentImport.Block> blocks() {
        return List.of(
                new ContentImport.Block(3, "FACTS", null, List.of(new ContentImport.BlockItem(2, "载重", "5 kg"),
                        new ContentImport.BlockItem(1, "航时", "90 分钟"))),
                new ContentImport.Block(1, "HEADING", "怎么巡", List.of()),
                new ContentImport.Block(2, "PARAGRAPH", "第一段\n第二段", List.of()));
    }

    private static List<ContentImport.Mention> mentions() {
        return List.of(new ContentImport.Mention(2, "ACTIVITY", ACTIVITY, "低空开放日"),
                new ContentImport.Mention(1, "PRODUCT", DOG, "巡检机器狗"));
    }

    private static ContentImport.Topic topic(String status, List<ContentImport.TopicItem> items) {
        return new ContentImport.Topic(TOPIC, "T1", "东营冬季低空周", "一周活动与场馆", "PROVIDER", EAGLE, "鹰眼智能巡检",
                DONGYING, LocalDate.of(2026, 12, 6), LocalDate.of(2026, 12, 12), COVER, status, items);
    }
}
