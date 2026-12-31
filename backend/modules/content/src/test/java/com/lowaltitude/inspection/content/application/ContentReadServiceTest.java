package com.lowaltitude.inspection.content.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Predicate;

import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentNewsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;

/**
 * 发现页图文内容的读取规则（H1，§27.1）。mapper 换成内存实现（按 ContentMapper 的 SQL 条件写）。
 * SQL 文本由 ContentMapperContractTest 检查，真实库上由一次性库上的迁移和开发种子检查。
 */
class ContentReadServiceTest {

    /** 北京时间 2026-11-20 00:30：“今天”按北京时间算。 */
    private static final Instant NOW = Instant.parse("2026-11-19T16:30:00Z");
    private static final OffsetDateTime NOW_UTC = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final String DONGYING = "370500";
    private static final String JINAN = "370100";
    private static final UUID EAGLE = UUID.fromString("f2000000-0000-4000-8000-000000000001");
    private static final UUID ROBOT = UUID.fromString("c1000000-0000-4000-8000-000000000001");
    private static final UUID DOG = UUID.fromString("c2000000-0000-4000-8000-000000000401");
    private static final UUID VENUE = UUID.fromString("b2000000-0000-4000-8000-000000000001");

    private final InMemoryMapper mapper = new InMemoryMapper();
    private final KnowledgeMapper knowledge = mock(KnowledgeMapper.class);
    private final ContentNewsMapper news = mock(ContentNewsMapper.class);
    private final ContentReadService service = new ContentReadService(mapper, knowledge, news, Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void newsFiltersAndPlacementKeepTheirOwnOrderingAndLimits() {
        service.news(DONGYING, "POLICY", null, 3, 5);
        verify(news).inCategory(DONGYING, NOW_UTC, "POLICY", 5, 10L);
        service.news(JINAN, null, "LIVE", 1, 20);
        verify(news).spotlight(JINAN, NOW_UTC, false, 6);
        service.news(JINAN, null, "PREVIEW", 1, 2);
        verify(news).spotlight(JINAN, NOW_UTC, true, 2);
        assertInvalid(() -> service.news(DONGYING, "OTHER", null, 1, 5));
        assertInvalid(() -> service.news(DONGYING, "REVIEW", "LIVE", 1, 5));
        assertInvalid(() -> service.news(DONGYING, null, "LIVE", 2, 5));
        assertInvalid(() -> service.related("ACTIVITY", DOG, JINAN, 3, true));
        service.related("PRODUCT", DOG, JINAN, 3, true);
        verify(news).productMedia("PRODUCT", DOG, JINAN, NOW_UTC, 3);
        verifyNoInteractions(knowledge);
    }

    @Test
    void onlyKnowledgeBrowsingMayPinTheFirstArticleAndOnlyAfterPageOne() {
        UUID lead = UUID.randomUUID();
        assertInvalid(() -> service.feed(DONGYING, "KNOWLEDGE", null, 1, 10, lead));
        assertInvalid(() -> service.feed(DONGYING, "KNOWLEDGE", "买", 2, 10, lead));
        assertInvalid(() -> service.feed(DONGYING, "RECOMMEND", null, 2, 10, lead));
        assertInvalid(() -> service.feed(DONGYING, "VIDEO", null, 2, 10, lead));
        service.feed(DONGYING, "KNOWLEDGE", "买", 1, 10);
        service.feed(DONGYING, "RECOMMEND", 1, 10);
        service.feed(DONGYING, "VIDEO", 1, 10);
        verifyNoInteractions(knowledge);
        service.feed(DONGYING, "KNOWLEDGE", null, 2, 1, lead);
        verify(knowledge).featuredPage(DONGYING, NOW_UTC, lead, 1, 1);
    }

    private final ContentMapper.ArticleRow dogCase = mapper.article("CASE", "一台机器狗如何完成园区夜间巡逻", "PROVIDER", EAGLE,
            "鹰眼智能巡检", false, DONGYING, 22);
    private final ContentMapper.ArticleRow buyDrone = mapper.article("KNOWLEDGE", "新手买无人机前，先弄清这 4 件事", "PLATFORM",
            null, "东营城市运营中心", false, null, 17);
    private final ContentMapper.ArticleRow robotTips = mapper.article("KNOWLEDGE", "给孩子选编程机器人，看这 5 点", "MERCHANT",
            ROBOT, "示例机器人商家", true, null, 24);
    private final ContentMapper.ArticleRow jinanCase = mapper.article("CASE", "济南的案例", "PROVIDER", EAGLE, "鹰眼智能巡检",
            false, JINAN, 1);

    // ---- 发现页 ----

    @Test
    void theRecommendFeedHasTheCitysContentAndCitylessKnowledgeNewestFirst() {
        ContentFeedView feed = service.feed(DONGYING, null, 1, 20);

        assertThat(feed.channel()).isEqualTo(ContentFeedChannel.RECOMMEND);
        assertThat(feed.items()).extracting(ContentArticleCardView::title).containsExactly(
                "新手买无人机前，先弄清这 4 件事", "一台机器狗如何完成园区夜间巡逻", "给孩子选编程机器人，看这 5 点");
        assertThat(feed.total()).isEqualTo(3);
        assertThat(feed.hasMore()).isFalse();
        assertThat(feed.items().get(1).author()).isEqualTo(new ContentAuthorView(ContentAuthorKind.PROVIDER, EAGLE,
                "鹰眼智能巡检"));
        assertThat(feed.items().get(0).author().organizationId()).isNull();
        assertThat(feed.items().get(0).cityCode()).isNull();
        assertThat(feed.items().get(2).sponsored()).isTrue();
        assertThat(feed.items().get(0).publishedAt()).isEqualTo(NOW_UTC.minusDays(17));
        // 济南只看到济南的案例和不分城市的知识。
        assertThat(service.feed(JINAN, "RECOMMEND", 1, 20).items()).extracting(ContentArticleCardView::title)
                .containsExactly("济南的案例", "新手买无人机前，先弄清这 4 件事", "给孩子选编程机器人，看这 5 点");
    }

    @Test
    void knowledgeIncludesLegacyArticlesWithoutDuplicatingThemAcrossPages() {
        assertThat(service.feed(DONGYING, "case", 1, 20).items()).extracting(ContentArticleCardView::kind)
                .containsExactly(ContentArticleKind.CASE);
        ContentFeedView knowledge = service.feed(DONGYING, "KNOWLEDGE", 1, 1);
        assertThat(knowledge.items()).extracting(ContentArticleCardView::title)
                .containsExactly("新手买无人机前，先弄清这 4 件事");
        assertThat(knowledge.total()).isEqualTo(3);
        assertThat(knowledge.hasMore()).isTrue();
        assertThat(service.feed(DONGYING, "KNOWLEDGE", 2, 1).items()).extracting(ContentArticleCardView::articleId)
                .containsExactly(dogCase.id());
        assertThat(service.feed(DONGYING, "KNOWLEDGE", 3, 1).hasMore()).isFalse();
        assertInvalid(() -> service.feed(DONGYING, "LIVE", 1, 20));
        assertInvalid(() -> service.feed(DONGYING, "CONTEST", 1, 20));
        assertInvalid(() -> service.feed("dongying", null, 1, 20));
        assertInvalid(() -> service.feed(null, null, 1, 20));
        assertInvalid(() -> service.feed(DONGYING, null, 0, 20));
        assertInvalid(() -> service.feed(DONGYING, null, 1, 51));
    }

    @Test
    void authorPageNeverMergesMaskedNamesOrReturnsPrivateOrOtherCityWorks() {
        UUID owner = UUID.randomUUID();
        var source = mapper.userVideo(owner, DONGYING, 2);
        var newer = mapper.userVideo(owner, DONGYING, 1);
        mapper.userVideo(UUID.randomUUID(), DONGYING, 1);
        mapper.userVideo(owner, JINAN, 1);
        mapper.userVideo(owner, DONGYING, -1);
        mapper.status(mapper.userVideo(owner, DONGYING, 2), "OFFLINE");
        mapper.status(mapper.userVideo(owner, DONGYING, 2), "DRAFT");

        ContentFeedView first = service.authorVideos(source.id(), DONGYING, 1, 1);
        assertThat(first.total()).isEqualTo(2);
        assertThat(first.hasMore()).isTrue();
        assertThat(first.items()).extracting(ContentArticleCardView::articleId).containsExactly(newer.id());
        assertThat(first.items().get(0).author()).isEqualTo(new ContentAuthorView(ContentAuthorKind.USER, null, "夏**"));
        assertThat(service.authorVideos(source.id(), DONGYING, 2, 1).items())
                .extracting(ContentArticleCardView::articleId).containsExactly(source.id());
        assertInvalid(() -> service.authorVideos(source.id(), DONGYING, 0, 1));
        assertInvalid(() -> service.authorVideos(source.id(), DONGYING, 1, 51));
        assertThatThrownBy(() -> service.authorVideos(source.id(), JINAN, 1, 12))
                .isInstanceOf(ContentNotFoundException.class);
        assertThatThrownBy(() -> service.authorVideos(dogCase.id(), DONGYING, 1, 12))
                .isInstanceOf(ContentNotFoundException.class);
        mapper.status(source, "OFFLINE");
        assertThatThrownBy(() -> service.authorVideos(source.id(), DONGYING, 1, 12))
                .isInstanceOf(ContentNotFoundException.class);
    }

    @Test
    void publicProfileFlowsThroughSearchKnowledgeAndAuthorCards() {
        String avatar = "https://media.example.com/public.jpg";
        var user = new ContentAuthorView(ContentAuthorKind.USER, null, "小夏老师", avatar, "教孩子玩编程");
        UUID video = UUID.randomUUID();
        UUID article = UUID.randomUUID();
        mapper.articles.add(new ContentMapper.ArticleRow(video, "VIDEO", "课堂", "USER", null, user.name(),
                avatar, user.bio(), false, DONGYING, null, false, NOW_UTC, 20, "PORTRAIT", null, null, 0));
        mapper.owners.put(video, UUID.randomUUID());
        mapper.statuses.add("PUBLISHED");
        mapper.articles.add(new ContentMapper.ArticleRow(article, "KNOWLEDGE", "教程", "USER", null, user.name(),
                avatar, user.bio(), false, DONGYING, null, false, NOW_UTC, null, null, null, null, 0));
        mapper.statuses.add("PUBLISHED");

        assertThat(service.feed(DONGYING, "RECOMMEND", "小 夏", 1, 10).items())
                .extracting(ContentArticleCardView::author).containsExactly(user, user);
        assertThat(service.article(article, DONGYING).author()).isEqualTo(user);
        assertThat(service.authorVideos(video, DONGYING, 1, 20).items())
                .extracting(ContentArticleCardView::author).containsExactly(user);
        assertThat(ContentReadService.author("USER", null, "夏**", "http://insecure.test/a.jpg", "  "))
                .isEqualTo(new ContentAuthorView(ContentAuthorKind.USER, null, "夏**"));
        assertThat(ContentReadService.author("PROVIDER", EAGLE, "鹰眼", avatar, user.bio()))
                .isEqualTo(new ContentAuthorView(ContentAuthorKind.PROVIDER, EAGLE, "鹰眼"));
    }

    // 1.2.0：推荐频道图文和视频按发布时间混排，视频卡片带时长和方向；视频频道按运营排序再按发布时间。
    @Test
    void videosMixIntoTheRecommendFeedAndHaveTheirOwnChannelInOperatorOrder() {
        ContentMapper.ArticleRow robot = mapper.video("3 分钟看懂编程机器人", "MERCHANT", ROBOT, "示例机器人商家", true,
                DONGYING, 16, 192, "LANDSCAPE", 60);
        ContentMapper.ArticleRow dog = mapper.video("机器狗园区夜巡实录", "PROVIDER", EAGLE, "鹰眼智能巡检", false,
                DONGYING, 23, 108, "PORTRAIT", 50);
        mapper.video("济南的视频", "PROVIDER", EAGLE, "鹰眼智能巡检", false, JINAN, 2, 30, "PORTRAIT", 99);

        ContentFeedView recommend = service.feed(DONGYING, null, 1, 20);
        assertThat(recommend.items()).extracting(ContentArticleCardView::title).containsExactly(
                "3 分钟看懂编程机器人", "新手买无人机前，先弄清这 4 件事", "一台机器狗如何完成园区夜间巡逻", "机器狗园区夜巡实录",
                "给孩子选编程机器人，看这 5 点");
        assertThat(recommend.items().get(0).kind()).isEqualTo(ContentArticleKind.VIDEO);
        assertThat(recommend.items().get(0).video())
                .isEqualTo(new ContentVideoSummaryView(192, ContentVideoOrientation.LANDSCAPE));
        assertThat(recommend.items().get(1).video()).isNull();

        ContentFeedView videos = service.feed(DONGYING, "video", 1, 20);
        assertThat(videos.channel()).isEqualTo(ContentFeedChannel.VIDEO);
        assertThat(videos.total()).isEqualTo(2);
        assertThat(videos.items()).extracting(ContentArticleCardView::articleId).containsExactly(robot.id(), dog.id());
        // 视频频道按运营排序：把机器狗排到前面。
        mapper.rank(dog, 70);
        assertThat(service.feed(DONGYING, "VIDEO", 1, 20).items()).extracting(ContentArticleCardView::articleId)
                .containsExactly(dog.id(), robot.id());
        assertThat(mapper.videoPagesAsked).isEqualTo(2);
    }

    // 视频不是图文：图文详情和相关内容都不给视频。
    @Test
    void videosAreNotArticles() {
        ContentMapper.ArticleRow robot = mapper.video("3 分钟看懂编程机器人", "MERCHANT", ROBOT, "示例机器人商家", true,
                DONGYING, 16, 192, "LANDSCAPE", 60);
        UUID kit = UUID.fromString("c2000000-0000-4000-8000-000000000101");
        mapper.ref(robot, "PRODUCT", kit, "编程机器人探索套装");

        assertRejected(() -> service.article(robot.id(), DONGYING));
        assertThat(service.related("PRODUCT", kit, DONGYING, null).items()).isEmpty();
    }

    @Test
    void draftsOfflineAndFutureArticlesAreNotShown() {
        mapper.status(mapper.article("CASE", "草稿", "PROVIDER", EAGLE, "鹰眼智能巡检", false, DONGYING, 1), "DRAFT");
        mapper.status(mapper.article("CASE", "下线", "PROVIDER", EAGLE, "鹰眼智能巡检", false, DONGYING, 1), "OFFLINE");
        mapper.article("CASE", "明天发布", "PROVIDER", EAGLE, "鹰眼智能巡检", false, DONGYING, -1);

        assertThat(service.feed(DONGYING, null, 1, 20).items()).extracting(ContentArticleCardView::title)
                .doesNotContain("草稿", "下线", "明天发布");
        assertThat(service.feed(DONGYING, null, 1, 20).total()).isEqualTo(3);
    }

    @Test
    void legacyFeedClientsAlwaysReceiveAnEmptyTopicsArray() {
        ContentFeedView feed = service.feed(DONGYING, "RECOMMEND", 1, 20);

        assertThat(feed.topics()).isEmpty();
        assertThat(service.feed(DONGYING, "RECOMMEND", 2, 20).topics()).isEmpty();
        assertThat(service.feed(DONGYING, "CASE", 1, 20).topics()).isEmpty();
    }

    @Test
    void searchMatchesTitleOrAuthorWithinTheVisibleChannelBeforePaging() {
        mapper.video("AI 机器狗巡逻", "PROVIDER", EAGLE, "鹰眼智能巡检", false, DONGYING, 1, 108, "PORTRAIT", 50);
        mapper.video("AI 机器狗演示", "PROVIDER", EAGLE, "鹰眼智能巡检", false, JINAN, 1, 90, "PORTRAIT", 50);

        ContentFeedView first = service.feed(DONGYING, "RECOMMEND", " 鹰眼 智能 ", 1, 1);
        assertThat(first.topics()).isEmpty();
        assertThat(first.items()).extracting(ContentArticleCardView::title).containsExactly("AI 机器狗巡逻");
        assertThat(first.total()).isEqualTo(2);
        assertThat(first.hasMore()).isTrue();
        ContentFeedView second = service.feed(DONGYING, "RECOMMEND", "鹰眼智能", 2, 1);
        assertThat(second.items()).extracting(ContentArticleCardView::title).containsExactly(dogCase.title());
        assertThat(second.hasMore()).isFalse();
        assertThat(service.feed(DONGYING, "VIDEO", "ai机器狗", 1, 20).total()).isEqualTo(1);
        assertThat(service.feed(DONGYING, "KNOWLEDGE", "机器狗", 1, 20).items())
                .extracting(ContentArticleCardView::articleId).containsExactly(dogCase.id());
        assertThat(service.feed(JINAN, "KNOWLEDGE", "机器狗", 1, 20).items()).isEmpty();
        assertThat(service.feed(DONGYING, "KNOWLEDGE", "这4件事", 1, 20).total()).isEqualTo(1);
        assertThat(service.feed(DONGYING, null, "%", 1, 20).total()).isZero();
        assertInvalid(() -> service.feed(DONGYING, null, " \t ", 1, 20));
        assertInvalid(() -> service.feed(DONGYING, null, "长".repeat(41), 1, 20));
    }

    // ---- 内容详情 ----

    @Test
    void anArticleHasItsBlocksInOrderAndItsRefsByStableId() {
        UUID facts = mapper.block(dogCase, "FACTS", null, List.of(new ContentBlockItemView("场景", "物流园区夜间安防")));
        mapper.block(dogCase, "PARAGRAPH", "白天人多车多，夜里出问题的往往是周界和堆场角落。", List.of());
        mapper.block(dogCase, "HEADING", "怎么巡", List.of());
        mapper.block(dogCase, "STEPS", null, List.of(new ContentBlockItemView("白天踏勘，定路线", "服务商到现场走一遍。"),
                new ContentBlockItemView("夜间按路线巡逻", "机器狗按预设路线走。")));
        mapper.block(dogCase, "LIST", null, List.of(new ContentBlockItemView("影像存档", " ")));
        mapper.ref(dogCase, "INSPECTION_SERVICE", UUID.fromString("77777777-7777-7777-7777-777777777777"), "园区综合巡检服务");
        mapper.ref(dogCase, "PRODUCT", DOG, "巡检机器狗");

        ContentArticleView view = service.article(dogCase.id(), DONGYING);

        assertThat(view.title()).isEqualTo("一台机器狗如何完成园区夜间巡逻");
        assertThat(view.blocks()).extracting(ContentBlockView::type).containsExactly(ContentBlockType.FACTS,
                ContentBlockType.PARAGRAPH, ContentBlockType.HEADING, ContentBlockType.STEPS, ContentBlockType.LIST);
        assertThat(view.blocks().get(0).items()).containsExactly(new ContentBlockItemView("场景", "物流园区夜间安防"));
        assertThat(view.blocks().get(0).text()).isNull();
        assertThat(view.blocks().get(1).items()).isEmpty();
        assertThat(view.blocks().get(3).items()).extracting(ContentBlockItemView::title)
                .containsExactly("白天踏勘，定路线", "夜间按路线巡逻");
        assertThat(view.blocks().get(4).items()).containsExactly(new ContentBlockItemView("影像存档", null));
        assertThat(view.refs()).extracting(ContentRefView::type, ContentRefView::refId).containsExactly(
                tuple(ContentRefType.INSPECTION_SERVICE, UUID.fromString("77777777-7777-7777-7777-777777777777")),
                tuple(ContentRefType.PRODUCT, DOG));
        assertThat(facts).isNotNull();
    }

    // 1.3.0 正文配图：只有 IMAGE 块带 image；地址只给受控 HTTPS 的，开发种子没有地址时 url 为 null、替代文字和图注照给。
    @Test
    void imageBlocksCarryTheirPictureAltAndCaption() {
        mapper.block(dogCase, "STEPS", null, List.of(new ContentBlockItemView("白天踏勘，定路线", null)));
        mapper.imageBlock(dogCase, "https://media.example.com/patrol.png", "无人机在园区上空巡查",
                "围墙外侧由无人机补充巡查，机器狗负责地面路线");
        mapper.imageBlock(dogCase, null, "无人机在园区上空巡查", " ");
        mapper.imageBlock(dogCase, "http://media.example.com/plain.png", "明文地址", null);

        ContentArticleView view = service.article(dogCase.id(), DONGYING);

        assertThat(view.blocks()).extracting(ContentBlockView::type).containsExactly(ContentBlockType.STEPS,
                ContentBlockType.IMAGE, ContentBlockType.IMAGE, ContentBlockType.IMAGE);
        assertThat(view.blocks().get(0).image()).isNull();
        assertThat(view.blocks().get(1).image()).isEqualTo(new ContentBlockImageView(
                "https://media.example.com/patrol.png", "无人机在园区上空巡查", "围墙外侧由无人机补充巡查，机器狗负责地面路线"));
        assertThat(view.blocks().get(1).text()).isNull();
        assertThat(view.blocks().get(1).items()).isEmpty();
        assertThat(view.blocks().get(2).image()).isEqualTo(new ContentBlockImageView(null, "无人机在园区上空巡查", null));
        assertThat(view.blocks().get(3).image().url()).isNull();
    }

    @Test
    void anArticleNotVisibleInTheCityIsNotFound() {
        assertRejected(() -> service.article(jinanCase.id(), DONGYING));
        assertRejected(() -> service.article(UUID.randomUUID(), DONGYING));
        assertThat(service.article(buyDrone.id(), JINAN).cityCode()).isNull();
        ContentMapper.ArticleRow offline = mapper.article("CASE", "下线", "PROVIDER", EAGLE, "鹰眼智能巡检", false,
                DONGYING, 1);
        mapper.status(offline, "OFFLINE");
        assertRejected(() -> service.article(offline.id(), DONGYING));
        assertInvalid(() -> service.article(null, DONGYING));
        assertInvalid(() -> service.article(dogCase.id(), ""));
    }

    @Test
    void onlyHttpsCoversWithAHostAreShown() {
        assertThat(ContentReadService.secureMedia("https://media.example.com/a.jpg", "题"))
                .isEqualTo(new ContentMediaView("https://media.example.com/a.jpg", "题"));
        assertThat(ContentReadService.secureMedia("http://media.example.com/a.jpg", "题")).isNull();
        assertThat(ContentReadService.secureMedia("https:///a.jpg", "题")).isNull();
        assertThat(ContentReadService.secureMedia(" ", "题")).isNull();
        assertThat(ContentReadService.secureMedia("https://bad host/a.jpg", "题")).isNull();
        assertThat(service.article(dogCase.id(), DONGYING).coverImage()).isNull();
    }

    // ---- R6-3 相关内容 ----

    @Test
    void relatedContentIsWhatMentionsTheObjectVisibleInTheCityNewestFirst() {
        UUID kit = UUID.fromString("c2000000-0000-4000-8000-000000000101");
        mapper.ref(dogCase, "PRODUCT", DOG, "巡检机器狗");
        mapper.ref(robotTips, "PRODUCT", kit, "编程机器人探索套装");
        mapper.ref(buyDrone, "PRODUCT", kit, "编程机器人探索套装");
        // 济南的、下线的、还没到发布时间的，和提到别的类型同一个 ID 的，都不给。
        mapper.ref(jinanCase, "PRODUCT", kit, "编程机器人探索套装");
        ContentMapper.ArticleRow offline = mapper.article("CASE", "下线", "PROVIDER", EAGLE, "鹰眼智能巡检", false,
                DONGYING, 1);
        mapper.status(offline, "OFFLINE");
        mapper.ref(offline, "PRODUCT", kit, "编程机器人探索套装");
        ContentMapper.ArticleRow future = mapper.article("CASE", "明天发布", "PROVIDER", EAGLE, "鹰眼智能巡检", false,
                DONGYING, -1);
        mapper.ref(future, "PRODUCT", kit, "编程机器人探索套装");
        mapper.ref(dogCase, "ACTIVITY", kit, "同一个 ID 的活动");

        ContentRelatedView related = service.related("PRODUCT", kit, DONGYING, null);

        assertThat(related.refType()).isEqualTo(ContentRefType.PRODUCT);
        assertThat(related.refId()).isEqualTo(kit);
        assertThat(related.items()).extracting(ContentArticleCardView::title)
                .containsExactly("新手买无人机前，先弄清这 4 件事", "给孩子选编程机器人，看这 5 点");
        assertThat(related.items().get(1).sponsored()).isTrue();
        assertThat(mapper.askedLimit).isEqualTo(ContentReadService.DEFAULT_RELATED_LIMIT);
        assertThat(service.related("product", DOG, DONGYING, 6).items()).extracting(ContentArticleCardView::title)
                .containsExactly("一台机器狗如何完成园区夜间巡逻");
        assertThat(mapper.askedLimit).isEqualTo(6);
        assertThat(service.related("PRODUCT", kit, DONGYING, 1).items()).hasSize(1);
        // 没人提到：空列表，不是 404。
        assertThat(service.related("VENUE", VENUE, DONGYING, null).items()).isEmpty();
    }

    @Test
    void relatedContentRejectsBadArguments() {
        assertInvalid(() -> service.related(null, DOG, DONGYING, null));
        assertInvalid(() -> service.related(" ", DOG, DONGYING, null));
        assertInvalid(() -> service.related("VIDEO", DOG, DONGYING, null));
        assertInvalid(() -> service.related("PRODUCT", null, DONGYING, null));
        assertInvalid(() -> service.related("PRODUCT", DOG, "dongying", null));
        assertInvalid(() -> service.related("PRODUCT", DOG, DONGYING, 0));
        assertInvalid(() -> service.related("PRODUCT", DOG, DONGYING, ContentReadService.MAX_RELATED_LIMIT + 1));
    }

    // ---- 辅助 ----

    private static void assertRejected(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOf(ContentNotFoundException.class);
    }

    private static void assertInvalid(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOf(IllegalArgumentException.class);
    }

    /** 内存里的 mapper：条件按 ContentMapper 的 SQL 写。 */
    private static final class InMemoryMapper implements ContentMapper {

        final List<ArticleRow> articles = new ArrayList<>();
        final List<String> statuses = new ArrayList<>();
        final List<BlockRow> blocks = new ArrayList<>();
        final List<UUID> blockArticles = new ArrayList<>();
        final List<BlockItemRow> items = new ArrayList<>();
        final List<UUID> refArticles = new ArrayList<>();
        final List<RefRow> refs = new ArrayList<>();
        final java.util.Map<UUID, Integer> ranks = new java.util.HashMap<>();
        final java.util.Map<UUID, UUID> owners = new java.util.HashMap<>();
        int askedLimit;
        int videoPagesAsked;

        /** status 默认 PUBLISHED（用 status(...) 改成草稿、下线）。daysAgo 为负表示还没到发布时间。 */
        ArticleRow article(String kind, String title, String authorKind, UUID org, String author, boolean sponsored,
                              String city, int daysAgo) {
            ArticleRow row = new ArticleRow(UUID.randomUUID(), kind, title, authorKind, org, author, null, null,
                    sponsored, city, null, true, NOW_UTC.minusDays(daysAgo), null, null, null, null, 0);
            articles.add(row);
            statuses.add("PUBLISHED");
            return row;
        }

        ArticleRow video(String title, String authorKind, UUID org, String author, boolean sponsored, String city,
                         int daysAgo, int seconds, String orientation, int rank) {
            ArticleRow row = new ArticleRow(UUID.randomUUID(), "VIDEO", title, authorKind, org, author, null, null,
                    sponsored, city, null, true, NOW_UTC.minusDays(daysAgo), seconds, orientation, null, null, 0);
            articles.add(row);
            statuses.add("PUBLISHED");
            ranks.put(row.id(), rank);
            return row;
        }

        ArticleRow userVideo(UUID owner, String city, int daysAgo) {
            var row = video("课堂视频", "USER", null, "夏**", false, city, daysAgo, 20, "PORTRAIT", 0);
            owners.put(row.id(), owner);
            return row;
        }

        @Override
        public long countAuthorVideos(UUID videoId, String cityCode, OffsetDateTime now) {
            return findAuthorVideos(videoId, cityCode, now, Integer.MAX_VALUE, 0).size();
        }

        @Override
        public List<ArticleRow> findAuthorVideos(UUID videoId, String cityCode, OffsetDateTime now, int limit, long offset) {
            var visible = feed(cityCode, "VIDEO", null, now);
            UUID owner = owners.get(videoId);
            if (owner == null || visible.stream().noneMatch(row -> row.id().equals(videoId))) return List.of();
            return visible.stream().filter(row -> owner.equals(owners.get(row.id()))).skip(offset).limit(limit).toList();
        }

        void rank(ArticleRow row, int rank) {
            ranks.put(row.id(), rank);
        }

        void status(ArticleRow row, String status) {
            statuses.set(articles.indexOf(row), status);
        }

        UUID block(ArticleRow article, String type, String text, List<ContentBlockItemView> blockItems) {
            BlockRow row = new BlockRow(UUID.randomUUID(), type, text, null, null, null);
            blocks.add(row);
            blockArticles.add(article.id());
            for (ContentBlockItemView item : blockItems) {
                items.add(new BlockItemRow(row.id(), item.title(), item.text()));
            }
            return row.id();
        }

        void imageBlock(ArticleRow article, String url, String alt, String caption) {
            blocks.add(new BlockRow(UUID.randomUUID(), "IMAGE", null, url, alt, caption));
            blockArticles.add(article.id());
        }

        void ref(ArticleRow article, String type, UUID id, String title) {
            refArticles.add(article.id());
            refs.add(new RefRow(type, id, title));
        }

        private Predicate<Integer> visible(String cityCode, OffsetDateTime now) {
            return i -> statuses.get(i).equals("PUBLISHED") && !articles.get(i).publishedAt().isAfter(now)
                    && (articles.get(i).cityCode() == null || articles.get(i).cityCode().equals(cityCode));
        }

        private List<ArticleRow> feed(String cityCode, String kind, String keyword, OffsetDateTime now) {
            List<ArticleRow> found = new ArrayList<>();
            for (int i = 0; i < articles.size(); i++) {
                ArticleRow article = articles.get(i);
                if (visible(cityCode, now).test(i) && (kind == null || article.kind().equals(kind)
                        || ("KNOWLEDGE".equals(kind) && "CASE".equals(article.kind())))
                        && (keyword == null || matches(article.title(), keyword) || matches(article.authorName(), keyword))) {
                    found.add(article);
                }
            }
            found.sort(Comparator.comparing(ArticleRow::publishedAt).reversed());
            return found;
        }

        private boolean matches(String value, String keyword) {
            return value.replaceAll("(?U)\\s+", "").toLowerCase(Locale.ROOT).contains(keyword);
        }

        @Override
        public long countFeed(String cityCode, String kind, String keyword, OffsetDateTime now) {
            return feed(cityCode, kind, keyword, now).size();
        }

        @Override
        public List<ArticleRow> findFeedPage(String cityCode, String kind, String keyword, OffsetDateTime now,
                                             int limit, int offset) {
            return feed(cityCode, kind, keyword, now).stream().skip(offset).limit(limit).toList();
        }

        @Override
        public List<ArticleRow> findVideoFeedPage(String cityCode, String kind, String keyword, OffsetDateTime now, int limit,
                                                  int offset) {
            videoPagesAsked++;
            return feed(cityCode, kind, keyword, now).stream()
                    .sorted(Comparator.comparing((ArticleRow row) -> ranks.getOrDefault(row.id(), 0)).reversed()
                            .thenComparing(Comparator.comparing(ArticleRow::publishedAt).reversed()))
                    .skip(offset).limit(limit).toList();
        }

        @Override
        public ArticleRow findArticle(UUID articleId, String cityCode, OffsetDateTime now) {
            for (int i = 0; i < articles.size(); i++) {
                if (articles.get(i).id().equals(articleId) && visible(cityCode, now).test(i)
                        && !articles.get(i).kind().equals("VIDEO")) {
                    return articles.get(i);
                }
            }
            return null;
        }

        @Override
        public List<BlockRow> findBlocks(UUID articleId) {
            List<BlockRow> found = new ArrayList<>();
            for (int i = 0; i < blocks.size(); i++) {
                if (blockArticles.get(i).equals(articleId)) {
                    found.add(blocks.get(i));
                }
            }
            return found;
        }

        @Override
        public List<BlockItemRow> findBlockItems(UUID articleId) {
            List<UUID> mine = findBlocks(articleId).stream().map(BlockRow::id).toList();
            return items.stream().filter(item -> mine.contains(item.blockId())).toList();
        }

        @Override
        public List<RefRow> findRefs(UUID articleId) {
            List<RefRow> found = new ArrayList<>();
            for (int i = 0; i < refs.size(); i++) {
                if (refArticles.get(i).equals(articleId)) {
                    found.add(refs.get(i));
                }
            }
            return found;
        }

        @Override
        public List<ArticleRow> findMentioning(String refType, UUID refId, String cityCode, OffsetDateTime now,
                                               int limit) {
            askedLimit = limit;
            List<UUID> mentioning = new ArrayList<>();
            for (int i = 0; i < refs.size(); i++) {
                if (refs.get(i).refType().equals(refType) && refs.get(i).refId().equals(refId)) {
                    mentioning.add(refArticles.get(i));
                }
            }
            return feed(cityCode, null, null, now).stream()
                    .filter(article -> !article.kind().equals("VIDEO"))
                    .filter(article -> mentioning.contains(article.id()))
                    .limit(limit)
                    .toList();
        }
    }
}
