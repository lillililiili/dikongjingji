package com.lowaltitude.inspection.content.application.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.ops.ContentOpsCodes.OpsAuthorKind;
import com.lowaltitude.inspection.content.application.ops.ContentOpsCodes.OpsBlockType;
import com.lowaltitude.inspection.content.application.ops.ContentOpsCodes.OpsContentStatus;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.ArticleDraft;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.AuthorDraft;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.BlockDraft;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.BlockItemDraft;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.NewsSettings;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.Operator;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.OpsArticleView;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.OpsBlockImageView;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.OpsVideoView;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.RefDraft;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews.VideoDraft;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentNewsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentOpsMapper;
import com.lowaltitude.inspection.ops.common.OpsChangeView;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/** 运营端“发现内容”（S3-1）：录入校验、上线前必填、版本号、上线下线和改动记录。 */
class ContentOpsServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-23T02:00:00Z");
    private static final OffsetDateTime NOW_UTC = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final UUID EAGLE = UUID.fromString("f2000000-0000-4000-8000-000000000001");
    private static final UUID ROBOT = UUID.fromString("c1000000-0000-4000-8000-000000000001");
    private static final UUID CUSTOMER = UUID.fromString("d0000000-0000-4000-8000-000000000001");
    private static final UUID DOG = UUID.fromString("c2000000-0000-4000-8000-000000000401");
    private static final UUID ACTIVITY = UUID.fromString("a2000000-0000-4000-8000-000000000001");
    private static final String DONGYING = "370500";
    private static final Operator OPERATOR = new Operator(UUID.fromString("90000000-0000-4000-8000-0000000000b1"),
            "平台运营（示例）");
    private static final String COVER = "https://media.example.com/ops-media/cover.webp";

    private final FakeStore store = new FakeStore();
    private final Map<UUID, ContentOpsPorts.Organization> organizations = new HashMap<>(Map.of(
            EAGLE, new ContentOpsPorts.Organization(EAGLE, "鹰眼智能巡检", "PROVIDER"),
            ROBOT, new ContentOpsPorts.Organization(ROBOT, "示例机器人商家", "PROVIDER"),
            CUSTOMER, new ContentOpsPorts.Organization(CUSTOMER, "示例企业客户", "CUSTOMER")));
    private final java.util.Set<UUID> deletedTargets = new java.util.HashSet<>();
    private final ContentNewsMapper news = org.mockito.Mockito.mock(ContentNewsMapper.class);
    private final ContentOpsService service = new ContentOpsService(store, store, news,
            id -> Optional.ofNullable(organizations.get(id)),
            code -> Map.of(DONGYING, "东营市", "370100", "济南市").containsKey(code)
                    ? Optional.of("城市") : Optional.empty(),
            (type, id) -> !deletedTargets.contains(id), Clock.fixed(NOW, ZoneOffset.UTC));

    // ---- 图文 ----

    @Test
    void aHeadlineMustBeNonCommercialAndTheArticleAvailableAtPublication() {
        NewsSettings placement = new NewsSettings("TECHNOLOGY", "编辑部", true, NOW_UTC.plusDays(1));
        UUID article = service.createArticle(caseDraft(COVER, COVER), OPERATOR).articleId();
        org.mockito.Mockito.when(news.settings(article)).thenReturn(placement);
        invalid(() -> service.publishArticle(article, 0, placement.expiresAt(), OPERATOR));
        invalid(() -> service.updateArticle(article, new ArticleDraft("KNOWLEDGE", "平台技术资料",
                new AuthorDraft("MERCHANT", ROBOT, null), DONGYING, COVER, false, List.of(paragraph()), List.of()),
                0, OPERATOR));
        assertThat(service.publishArticle(article, 0, NOW_UTC.plusHours(1), OPERATOR).status())
                .isEqualTo(OpsContentStatus.PUBLISHED);
    }

    @Test
    void ordinaryEditorCannotRepublishOrRewriteGrantBoundArticles() {
        UUID id = service.createArticle(caseDraft(null, null), OPERATOR).articleId();
        org.mockito.Mockito.when(news.selectionManaged(id)).thenReturn(true);
        assertThat(rejected(() -> service.updateArticle(id, caseDraft(null, null), 0, OPERATOR)).error())
                .isEqualTo(ContentOpsError.SELECTION_MANAGED);
        assertThat(rejected(() -> service.publishArticle(id, 0, null, OPERATOR)).error())
                .isEqualTo(ContentOpsError.SELECTION_MANAGED);
    }

    @Test
    void removingADraftChecksTheVersionAndRecordsTheOperator() {
        UUID article = service.createArticle(caseDraft(null, null), OPERATOR).articleId();
        assertThat(rejected(() -> service.deleteArticle(article, true, 0, OPERATOR)).error())
                .isEqualTo(ContentOpsError.NOT_FOUND);
        assertThat(rejected(() -> service.deleteArticle(article, false, 1, OPERATOR)).error())
                .isEqualTo(ContentOpsError.VERSION_CONFLICT);
        service.deleteArticle(article, false, 0, OPERATOR);
        assertThat(rejected(() -> service.article(article)).error()).isEqualTo(ContentOpsError.NOT_FOUND);
        assertThat(store.changes.stream().filter(change -> "DELETE".equals(change.action())))
                .extracting(ContentOpsMapper.ChangeRow::subjectId).containsExactly(article);
    }

    @Test
    void deletedExternalTargetsCannotBeMentionedInArticles() {
        deletedTargets.add(ACTIVITY);
        assertThat(rejected(() -> service.createArticle(caseDraft(null, null), OPERATOR)).error())
                .isEqualTo(ContentOpsError.TARGET_DELETED);
        assertThat(store.articles).isEmpty();
    }

    @Test
    void suspendedOrganizationsCanKeepDraftsAndOfflineExistingContentButCannotPublish() {
        String playUrl = "https://media.example.com/ops-media/video.mp4";
        UUID liveArticle = service.createArticle(caseDraft(COVER, COVER), OPERATOR).articleId();
        service.publishArticle(liveArticle, 0, null, OPERATOR);
        UUID liveVideo = service.createVideo(video(COVER, playUrl), OPERATOR).videoId();
        service.publishVideo(liveVideo, 0, null, OPERATOR);

        organizations.put(EAGLE, new ContentOpsPorts.Organization(EAGLE, "鹰眼智能巡检", "PROVIDER", true));
        organizations.put(ROBOT, new ContentOpsPorts.Organization(ROBOT, "示例机器人商家", "PROVIDER", true));

        // 已上线内容原机构不变时，资质复核挂起期间仍允许修正文案；但把已上线内容改挂到另一家挂起机构必须 409 拦截。
        assertThat(service.updateVideo(liveVideo, video(COVER, playUrl), 1, OPERATOR).version()).isEqualTo(2);
        VideoDraft switchedVideo = new VideoDraft("4K 航拍黄河口", new AuthorDraft("MERCHANT", ROBOT, null), DONGYING,
                COVER, true, 95, "LANDSCAPE", playUrl, "一句话说明", List.of("航拍"), 60, List.of());
        assertThat(rejected(() -> service.updateVideo(liveVideo, switchedVideo, 2, OPERATOR)).error())
                .isEqualTo(ContentOpsError.AUTHOR_NOT_QUALIFIED);
        ArticleDraft switchedArticle = new ArticleDraft("CASE", "案例", new AuthorDraft("MERCHANT", ROBOT, null),
                DONGYING, COVER, true, List.of(new BlockDraft("PARAGRAPH", "正文", null, null, null, null)), List.of());
        assertThat(rejected(() -> service.updateArticle(liveArticle, switchedArticle, 1, OPERATOR)).error())
                .isEqualTo(ContentOpsError.AUTHOR_NOT_QUALIFIED);

        UUID articleDraft = service.createArticle(caseDraft(COVER, COVER), OPERATOR).articleId();
        UUID videoDraft = service.createVideo(video(COVER, playUrl), OPERATOR).videoId();

        assertThat(rejected(() -> service.publishArticle(articleDraft, 0, null, OPERATOR)).error())
                .isEqualTo(ContentOpsError.AUTHOR_NOT_QUALIFIED);
        assertThat(rejected(() -> service.publishVideo(videoDraft, 0, null, OPERATOR)).error())
                .isEqualTo(ContentOpsError.AUTHOR_NOT_QUALIFIED);

        // 已上线后才进入挂起状态的视频仍允许正常下线；资质复核通过后草稿即可上线。
        assertThat(service.offlineVideo(liveVideo, 2, OPERATOR).status()).isEqualTo(OpsContentStatus.OFFLINE);

        organizations.put(EAGLE, new ContentOpsPorts.Organization(EAGLE, "鹰眼智能巡检", "PROVIDER", false));
        organizations.put(ROBOT, new ContentOpsPorts.Organization(ROBOT, "示例机器人商家", "PROVIDER", false));
        assertThat(service.publishArticle(articleDraft, 0, null, OPERATOR).status()).isEqualTo(OpsContentStatus.PUBLISHED);
        assertThat(service.publishVideo(videoDraft, 0, null, OPERATOR).status()).isEqualTo(OpsContentStatus.PUBLISHED);
    }

    @Test
    void aNewArticleIsADraftWithEveryBlockTypeAndTheAuthorsNameSnapshot() {
        OpsArticleView created = service.createArticle(caseDraft(null, null), OPERATOR);

        assertThat(created.status()).isEqualTo(OpsContentStatus.DRAFT);
        assertThat(created.version()).isZero();
        assertThat(created.publishedAt()).isNull();
        assertThat(created.author().name()).isEqualTo("鹰眼智能巡检");
        assertThat(created.sponsored()).isFalse();
        assertThat(created.blocks()).extracting(block -> block.type()).containsExactly(OpsBlockType.FACTS,
                OpsBlockType.PARAGRAPH, OpsBlockType.HEADING, OpsBlockType.STEPS, OpsBlockType.IMAGE,
                OpsBlockType.LIST, OpsBlockType.TIP, OpsBlockType.NOTICE);
        assertThat(created.blocks().get(4).image()).isEqualTo(new OpsBlockImageView(null, "无人机在园区上空巡查",
                "围墙外侧由无人机补充巡查，机器狗负责地面路线"));
        assertThat(created.blocks().get(1).text()).isEqualTo("第一段\n第二段");
        assertThat(created.blocks().get(3).items()).hasSize(2);
        assertThat(created.refs()).extracting(ref -> ref.refId()).containsExactly(DOG, ACTIVITY);
        // 没封面、配图没地址：上线还差这两样。
        assertThat(created.publishMissing()).containsExactly("coverUrl", "imageUrl");
        assertThat(service.articleChanges(created.articleId())).singleElement().satisfies(change -> {
            assertThat(change.action()).isEqualTo("CREATE");
            assertThat(change.subjectType()).isEqualTo("ARTICLE");
            assertThat(change.operatorName()).isEqualTo("平台运营（示例）");
            assertThat(change.summary()).isEqualTo("新建草稿：一台机器狗如何完成园区夜间巡逻");
        });
    }

    @Test
    void publishingNeedsTheRequiredFieldsAndKeepsTheTimeOnOffline() {
        OpsArticleView draft = service.createArticle(caseDraft(null, null), OPERATOR);

        OpsException incomplete = rejected(() -> service.publishArticle(draft.articleId(), 0, null, OPERATOR));
        assertThat(incomplete.error()).isEqualTo(ContentOpsError.PUBLISH_INCOMPLETE);
        assertThat(incomplete.details()).isEqualTo(Map.of("missing", List.of("coverUrl", "imageUrl")));

        OpsArticleView complete = service.updateArticle(draft.articleId(),
                caseDraft(COVER, "https://media.example.com/ops-media/patrol.png"), 0, OPERATOR);
        assertThat(complete.version()).isEqualTo(1);
        assertThat(complete.publishMissing()).isEmpty();
        // 带旧版本号：别人刚改过。
        assertThat(rejected(() -> service.publishArticle(draft.articleId(), 0, null, OPERATOR)).error())
                .isEqualTo(ContentOpsError.VERSION_CONFLICT);

        OpsArticleView published = service.publishArticle(draft.articleId(), 1, null, OPERATOR);
        assertThat(published.status()).isEqualTo(OpsContentStatus.PUBLISHED);
        assertThat(published.publishedAt()).isEqualTo(NOW_UTC);
        assertThat(rejected(() -> service.publishArticle(draft.articleId(), 2, null, OPERATOR)).error())
                .isEqualTo(ContentOpsError.STATUS_CONFLICT);
        // 已上线的改完也要齐：去掉封面不行。
        assertThat(rejected(() -> service.updateArticle(draft.articleId(), caseDraft(null,
                "https://media.example.com/ops-media/patrol.png"), 2, OPERATOR)).details())
                .isEqualTo(Map.of("missing", List.of("coverUrl")));

        OpsArticleView offline = service.offlineArticle(draft.articleId(), 2, OPERATOR);
        assertThat(offline.status()).isEqualTo(OpsContentStatus.OFFLINE);
        assertThat(offline.publishedAt()).isEqualTo(NOW_UTC);
        assertThat(rejected(() -> service.offlineArticle(draft.articleId(), 3, OPERATOR)).error())
                .isEqualTo(ContentOpsError.STATUS_CONFLICT);

        // 下线的可以再上线，定在以后发布；太早、太晚都不收。
        assertThatThrownBy(() -> service.publishArticle(draft.articleId(), 3, NOW_UTC.minusHours(1), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.publishArticle(draft.articleId(), 3, NOW_UTC.plusDays(400), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        OpsArticleView scheduled = service.publishArticle(draft.articleId(), 3,
                OffsetDateTime.parse("2026-11-25T09:30:00+08:00"), OPERATOR);
        assertThat(scheduled.publishedAt()).isEqualTo(OffsetDateTime.parse("2026-11-25T01:30:00Z"));

        assertThat(service.articleChanges(draft.articleId())).extracting(OpsChangeView::action)
                .containsExactly("PUBLISH", "OFFLINE", "PUBLISH", "UPDATE", "CREATE");
        assertThat(service.articleChanges(draft.articleId()).get(0).summary())
                .isEqualTo("上线，定时发布 11-25 09:30（北京时间）");
        assertThat(service.articleChanges(draft.articleId()).get(2).summary()).isEqualTo("上线，立即发布");
    }

    @Test
    void authorsCitiesAndBlocksAreChecked() {
        // 旧工作台传入的 CASE 统一写为知识，机构仍须有效。
        OpsArticleView legacy = service.createArticle(article("CASE", platform("东营城市运营中心"), null,
                List.of(paragraph())), OPERATOR);
        assertThat(legacy.kind().name()).isEqualTo("KNOWLEDGE");
        assertThat(legacy.cityCode()).isNull();
        invalid(() -> service.createArticle(article("UNKNOWN", provider(EAGLE), null, List.of(paragraph())), OPERATOR));
        assertThat(rejected(() -> service.createArticle(article("CASE", provider(CUSTOMER), DONGYING,
                List.of(paragraph())), OPERATOR)).error()).isEqualTo(ContentOpsError.AUTHOR_INVALID);
        assertThat(rejected(() -> service.createArticle(article("CASE", provider(UUID.randomUUID()), DONGYING,
                List.of(paragraph())), OPERATOR)).error()).isEqualTo(ContentOpsError.AUTHOR_INVALID);
        assertThat(rejected(() -> service.createArticle(article("CASE", provider(EAGLE), "999999",
                List.of(paragraph())), OPERATOR)).error()).isEqualTo(ContentOpsError.CITY_UNKNOWN);

        // 知识可以不分城市；商家发布的是广告；平台署名不带机构。
        OpsArticleView knowledge = service.createArticle(article("KNOWLEDGE",
                new AuthorDraft("MERCHANT", ROBOT, null), null, List.of(paragraph())), OPERATOR);
        assertThat(knowledge.cityCode()).isNull();
        assertThat(knowledge.sponsored()).isTrue();
        assertThat(knowledge.author().kind()).isEqualTo(OpsAuthorKind.MERCHANT);
        invalid(() -> service.createArticle(article("KNOWLEDGE", new AuthorDraft("PLATFORM", EAGLE, "平台"), null,
                List.of(paragraph())), OPERATOR));

        // 块的类型和内容要对上。
        for (BlockDraft bad : List.of(
                new BlockDraft("PARAGRAPH", " ", null, null, null, null),
                new BlockDraft("PARAGRAPH", "有字", List.of(new BlockItemDraft("条目", null)), null, null, null),
                new BlockDraft("HEADING", "很".repeat(61), null, null, null, null),
                new BlockDraft("FACTS", null, List.of(), null, null, null),
                new BlockDraft("STEPS", "多了字", List.of(new BlockItemDraft("一", null)), null, null, null),
                new BlockDraft("IMAGE", null, null, COVER, null, null),
                new BlockDraft("IMAGE", "多了字", null, COVER, "替代", null),
                new BlockDraft("IMAGE", null, null, "http://media.example.com/a.png", "替代", null),
                new BlockDraft("TIP", "提示", null, COVER, null, null),
                new BlockDraft("VIDEO", "x", null, null, null, null))) {
            invalid(() -> service.createArticle(article("KNOWLEDGE", platform("平台"), null, List.of(bad)), OPERATOR));
        }
        // 同一个对象提到两次、封面不是 https 都不收。
        invalid(() -> service.createArticle(new ArticleDraft("KNOWLEDGE", "标题", platform("平台"), null, null, false,
                List.of(paragraph()), List.of(new RefDraft("PRODUCT", DOG, "狗"), new RefDraft("product", DOG, "狗"))),
                OPERATOR));
        invalid(() -> service.createArticle(new ArticleDraft("KNOWLEDGE", "标题", platform("平台"), null,
                "http://media.example.com/a.jpg", false, List.of(paragraph()), List.of()), OPERATOR));
    }

    @Test
    void anArticleWithoutBlocksOrWithAStoppedAuthorCannotGoOnline() {
        OpsArticleView empty = service.createArticle(new ArticleDraft("CASE", "空的", provider(EAGLE), DONGYING, COVER,
                true, List.of(), List.of()), OPERATOR);
        assertThat(empty.publishMissing()).containsExactly("blocks");
        assertThat(empty.sample()).isTrue();

        OpsArticleView ready = service.createArticle(article("CASE", provider(EAGLE), DONGYING, List.of(paragraph())),
                OPERATOR);
        organizations.remove(EAGLE);
        assertThat(rejected(() -> service.publishArticle(ready.articleId(), 0, null, OPERATOR)).details())
                .isEqualTo(Map.of("missing", List.of("author", "coverUrl")));
    }

    @Test
    void listsFilterAndPage() {
        service.createArticle(caseDraft(null, null), OPERATOR);
        service.createArticle(article("KNOWLEDGE", platform("东营城市运营中心"), null, List.of(paragraph())), OPERATOR);
        service.createVideo(video(null, null), OPERATOR);

        assertThat(service.articles(null, null, null, null, 1, 20).items()).hasSize(2);
        assertThat(service.articles(null, "case", null, null, 1, 20).items()).isEmpty();
        assertThat(service.articles(null, "KNOWLEDGE", null, null, 1, 20).items()).hasSize(2)
                .allSatisfy(item -> assertThat(item.kind()).isEqualTo("KNOWLEDGE"));
        assertThat(service.articles("运营中心", null, null, null, 1, 20).items()).hasSize(1);
        assertThat(service.articles(null, null, DONGYING, "DRAFT", 1, 1)).satisfies(page -> {
            assertThat(page.total()).isEqualTo(1);
            assertThat(page.hasMore()).isFalse();
        });
        assertThat(service.articles(null, null, null, null, 1, 1).hasMore()).isTrue();
        assertThat(service.videos(null, null, null, 1, 20).items()).singleElement()
                .satisfies(item -> assertThat(item.kind()).isEqualTo("VIDEO"));
        invalid(() -> service.articles(null, "VIDEO", null, null, 1, 20));
        invalid(() -> service.articles(null, null, "abc", null, 1, 20));
        invalid(() -> service.articles(null, null, null, "GONE", 1, 20));
        invalid(() -> service.articles(null, null, null, null, 1, 51));
    }

    // ---- 视频 ----

    @Test
    void videosNeedACoverAndAPlayAddressAndAreNotArticles() {
        OpsVideoView created = service.createVideo(video(null, null), OPERATOR);
        assertThat(created.tags()).containsExactly("航拍", "黄河口");
        assertThat(created.rank()).isEqualTo(60);
        assertThat(created.durationSeconds()).isEqualTo(95);
        assertThat(created.publishMissing()).containsExactly("coverUrl", "playUrl");
        assertThat(rejected(() -> service.article(created.videoId())).error()).isEqualTo(ContentOpsError.NOT_FOUND);
        assertThat(rejected(() -> service.publishVideo(created.videoId(), 0, null, OPERATOR)).details())
                .isEqualTo(Map.of("missing", List.of("coverUrl", "playUrl")));

        OpsVideoView ready = service.updateVideo(created.videoId(),
                video(COVER, "https://media.example.com/ops-media/clip.mp4"), 0, OPERATOR);
        OpsVideoView published = service.publishVideo(ready.videoId(), ready.version(), null, OPERATOR);
        assertThat(published.status()).isEqualTo(OpsContentStatus.PUBLISHED);
        assertThat(published.playUrl()).isEqualTo("https://media.example.com/ops-media/clip.mp4");
        assertThat(service.videoChanges(created.videoId())).extracting(OpsChangeView::subjectType)
                .containsOnly("VIDEO");

        OpsArticleView article = service.createArticle(caseDraft(null, null), OPERATOR);
        assertThat(rejected(() -> service.video(article.articleId())).error()).isEqualTo(ContentOpsError.NOT_FOUND);

        invalid(() -> service.createVideo(new VideoDraft("标题", provider(EAGLE), DONGYING, null, false, 0,
                "PORTRAIT", null, null, List.of(), null, List.of()), OPERATOR));
        invalid(() -> service.createVideo(new VideoDraft("标题", provider(EAGLE), DONGYING, null, false, 30,
                "PORTRAIT", null, null, List.of("有 空格"), null, List.of()), OPERATOR));
        invalid(() -> service.createVideo(new VideoDraft("标题", provider(EAGLE), DONGYING, null, false, 30,
                "PORTRAIT", null, null, List.of(), 10_000, List.of()), OPERATOR));
        invalid(() -> service.createVideo(new VideoDraft("标题", provider(EAGLE), null, null, false, 30,
                "PORTRAIT", null, null, List.of(), null, List.of()), OPERATOR));
    }

    // ---- 小工具 ----

    private static AuthorDraft provider(UUID organizationId) {
        return new AuthorDraft("PROVIDER", organizationId, null);
    }

    private static AuthorDraft platform(String name) {
        return new AuthorDraft("PLATFORM", null, name);
    }

    private static BlockDraft paragraph() {
        return new BlockDraft("PARAGRAPH", "一段正文", null, null, null, null);
    }

    private static ArticleDraft article(String kind, AuthorDraft author, String city, List<BlockDraft> blocks) {
        return new ArticleDraft(kind, "标题", author, city, null, false, blocks, List.of());
    }

    /** 画板 ContentArticle 的案例：全部块类型，“怎么巡”后面一张配图。 */
    private static ArticleDraft caseDraft(String cover, String imageUrl) {
        return new ArticleDraft("CASE", " 一台机器狗如何完成园区夜间巡逻 ", provider(EAGLE), DONGYING, cover, true, List.of(
                new BlockDraft("FACTS", null, List.of(new BlockItemDraft("场景", "物流园区夜间安防")), null, null, null),
                new BlockDraft("PARAGRAPH", "第一段\r\n第二段", null, null, null, null),
                new BlockDraft("HEADING", "怎么巡", null, null, null, null),
                new BlockDraft("STEPS", null, List.of(new BlockItemDraft("白天踏勘，定路线", "服务商到现场走一遍。"),
                        new BlockItemDraft("夜间按路线巡逻", null)), null, null, null),
                new BlockDraft("IMAGE", null, null, imageUrl, "无人机在园区上空巡查", "围墙外侧由无人机补充巡查，机器狗负责地面路线"),
                new BlockDraft("LIST", null, List.of(new BlockItemDraft("巡检报告", "每趟的路线、点位和时间")), null, null,
                        null),
                new BlockDraft("TIP", "提示", null, null, null, null),
                new BlockDraft("NOTICE", "案例由服务商提供。", null, null, null, null)),
                List.of(new RefDraft("PRODUCT", DOG, "巡检机器狗"), new RefDraft("ACTIVITY", ACTIVITY, "编程挑战赛")));
    }

    private static VideoDraft video(String cover, String playUrl) {
        return new VideoDraft("4K 航拍黄河口", provider(EAGLE), DONGYING, cover, true, 95, "LANDSCAPE", playUrl,
                "一句话说明", List.of("#航拍", "黄河口", "航拍"), 60, List.of(new RefDraft("PRODUCT", DOG, "巡检机器狗")));
    }

    private static OpsException rejected(Executable call) {
        try {
            call.execute();
        } catch (OpsException rejection) {
            return rejection;
        } catch (Throwable other) {
            throw new AssertionError("expected an OpsException", other);
        }
        throw new AssertionError("expected an OpsException");
    }

    private static void invalid(Executable call) {
        assertThatThrownBy(call::execute).isInstanceOf(IllegalArgumentException.class);
    }

    /** 内存里的内容表：运营端的读写和公开读取共用的那几个查询。 */
    static final class FakeStore implements ContentOpsMapper, ContentMapper {

        final Map<UUID, OpsArticleRow> articles = new LinkedHashMap<>();
        final List<BlockRow> blocks = new ArrayList<>();
        final Map<UUID, UUID> blockArticle = new HashMap<>();
        final List<BlockItemRow> blockItems = new ArrayList<>();
        final Map<UUID, List<RefRow>> refs = new HashMap<>();
        final Set<UUID> deletedArticles = new java.util.HashSet<>();
        final List<ChangeRow> changes = new ArrayList<>();

        private List<OpsArticleRow> filtered(boolean video, String kind, String cityCode, String status,
                                             String keyword) {
            return articles.values().stream()
                    .filter(row -> "VIDEO".equals(row.kind()) == video)
                    .filter(row -> kind == null || kind.equals(row.kind()))
                    .filter(row -> cityCode == null || cityCode.equals(row.cityCode()))
                    .filter(row -> status == null || status.equals(row.status()))
                    .filter(row -> keyword == null || row.title().contains(keyword)
                            || row.authorName().contains(keyword))
                    .sorted(Comparator.comparing(OpsArticleRow::updatedAt).reversed())
                    .toList();
        }

        @Override
        public long countArticles(boolean video, String kind, String cityCode, String status, String keyword) {
            return filtered(video, kind, cityCode, status, keyword).size();
        }

        @Override
        public List<OpsArticleRow> findArticles(boolean video, String kind, String cityCode, String status,
                                                String keyword, int limit, int offset) {
            return filtered(video, kind, cityCode, status, keyword).stream().skip(offset).limit(limit).toList();
        }

        @Override
        public OpsArticleRow findArticle(UUID id) {
            return articles.get(id);
        }

        @Override
        public OpsArticleRow lockArticle(UUID id) {
            return articles.get(id);
        }

        @Override
        public int insertArticle(ArticleWrite row, OffsetDateTime at) {
            articles.put(row.id(), new OpsArticleRow(row.id(), row.kind(), row.title(), row.authorKind(),
                    row.authorOrgId(), row.authorName(), row.sponsored(), row.cityCode(), row.coverUrl(), row.sample(),
                    "DRAFT", null, row.videoDurationSeconds(), row.videoOrientation(), row.videoUrl(),
                    row.videoCaption(), row.videoTags(), row.videoRank(), 0, at.plusNanos(articles.size()), true));
            return 1;
        }

        @Override
        public int updateArticle(ArticleWrite row, int version, OffsetDateTime at) {
            OpsArticleRow current = articles.get(row.id());
            if (current == null || current.version() != version) {
                return 0;
            }
            articles.put(row.id(), new OpsArticleRow(row.id(), row.kind(), row.title(), row.authorKind(),
                    row.authorOrgId(), row.authorName(), row.sponsored(), row.cityCode(), row.coverUrl(), row.sample(),
                    current.status(), current.publishedAt(), row.videoDurationSeconds(), row.videoOrientation(),
                    row.videoUrl(), row.videoCaption(), row.videoTags(), row.videoRank(), version + 1, at, current.deletable()));
            return 1;
        }

        @Override
        public int updateArticleStatus(UUID id, String status, OffsetDateTime publishedAt, int version,
                                       OffsetDateTime at) {
            OpsArticleRow c = articles.get(id);
            if (c == null || c.version() != version) {
                return 0;
            }
            articles.put(id, new OpsArticleRow(c.id(), c.kind(), c.title(), c.authorKind(), c.authorOrgId(),
                    c.authorName(), c.sponsored(), c.cityCode(), c.coverUrl(), c.sample(), status, publishedAt,
                    c.videoDurationSeconds(), c.videoOrientation(), c.videoUrl(), c.videoCaption(), c.videoTags(),
                    c.videoRank(), version + 1, at, !"PUBLISHED".equals(status)));
            return 1;
        }

        @Override
        public int deleteArticleDraft(UUID id, int version, OffsetDateTime at) {
            OpsArticleRow row = articles.get(id);
            if (row == null || row.version() != version || !row.deletable()) return 0;
            deletedArticles.add(id);
            articles.remove(id);
            return 1;
        }

        @Override
        public boolean articleExists(UUID id) {
            return articles.containsKey(id) || deletedArticles.contains(id);
        }

        @Override
        public int upsertArticle(ArticleWrite row, String status, OffsetDateTime publishedAt, OffsetDateTime at) {
            if (deletedArticles.contains(row.id())) return 0;
            OpsArticleRow current = articles.get(row.id());
            articles.put(row.id(), new OpsArticleRow(row.id(), row.kind(), row.title(), row.authorKind(),
                    row.authorOrgId(), row.authorName(), row.sponsored(), row.cityCode(), row.coverUrl(), row.sample(),
                    status, publishedAt, row.videoDurationSeconds(), row.videoOrientation(), row.videoUrl(),
                    row.videoCaption(), row.videoTags(), row.videoRank(), current == null ? 0 : current.version() + 1,
                    at, !"PUBLISHED".equals(status)));
            return 1;
        }

        @Override
        public int deleteBlocks(UUID articleId) {
            List<UUID> gone = blocks.stream().map(BlockRow::id).filter(id -> articleId.equals(blockArticle.get(id)))
                    .toList();
            blocks.removeIf(block -> gone.contains(block.id()));
            blockItems.removeIf(item -> gone.contains(item.blockId()));
            return gone.size();
        }

        @Override
        public int insertBlock(UUID id, UUID articleId, int sortOrder, String blockType, String text, String imageUrl,
                               String imageAlt, String imageCaption) {
            blocks.add(new BlockRow(id, blockType, text, imageUrl, imageAlt, imageCaption));
            blockArticle.put(id, articleId);
            return 1;
        }

        @Override
        public int insertBlockItem(UUID blockId, int sortOrder, String title, String text) {
            blockItems.add(new BlockItemRow(blockId, title, text));
            return 1;
        }

        @Override
        public int deleteRefs(UUID articleId) {
            List<RefRow> removed = refs.remove(articleId);
            return removed == null ? 0 : removed.size();
        }

        @Override
        public int insertRef(UUID articleId, int sortOrder, String refType, UUID refId, String title) {
            refs.computeIfAbsent(articleId, id -> new ArrayList<>()).add(new RefRow(refType, refId, title));
            return 1;
        }

        @Override
        public int insertChange(UUID id, String subjectType, UUID subjectId, String action, String summary,
                                UUID operatorId, String operatorName, OffsetDateTime at) {
            changes.add(new ChangeRow(id, subjectType, subjectId, action, summary, operatorName,
                    at.plusNanos(changes.size())));
            return 1;
        }

        @Override
        public List<ChangeRow> findChanges(String subjectType, UUID subjectId, int limit) {
            return changes.stream()
                    .filter(change -> change.subjectType().equals(subjectType) && change.subjectId().equals(subjectId))
                    .sorted(Comparator.comparing(ChangeRow::changedAt).reversed())
                    .limit(limit)
                    .toList();
        }

        // ---- 公开读取那边用到的 ----

        @Override
        public List<BlockRow> findBlocks(UUID articleId) {
            return blocks.stream().filter(block -> articleId.equals(blockArticle.get(block.id()))).toList();
        }

        @Override
        public List<BlockItemRow> findBlockItems(UUID articleId) {
            return blockItems.stream().filter(item -> articleId.equals(blockArticle.get(item.blockId()))).toList();
        }

        @Override
        public List<RefRow> findRefs(UUID articleId) {
            return refs.getOrDefault(articleId, List.of());
        }

        @Override
        public long countFeed(String cityCode, String kind, String keyword, OffsetDateTime now) {
            throw new UnsupportedOperationException();
        }

        @Override
        public long countAuthorVideos(UUID videoId, String cityCode, OffsetDateTime now) {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<ArticleRow> findAuthorVideos(UUID videoId, String cityCode, OffsetDateTime now, int limit, long offset) {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<ArticleRow> findFeedPage(String cityCode, String kind, String keyword, OffsetDateTime now,
                                             int limit, int offset) {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<ArticleRow> findVideoFeedPage(String cityCode, String kind, String keyword, OffsetDateTime now, int limit,
                                                  int offset) {
            throw new UnsupportedOperationException();
        }

        @Override
        public ArticleRow findArticle(UUID articleId, String cityCode, OffsetDateTime now) {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<ArticleRow> findMentioning(String refType, UUID refId, String cityCode, OffsetDateTime now,
                                               int limit) {
            throw new UnsupportedOperationException();
        }
    }
}
