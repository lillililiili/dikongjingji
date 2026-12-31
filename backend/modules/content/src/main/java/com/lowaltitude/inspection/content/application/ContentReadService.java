package com.lowaltitude.inspection.content.application;

import java.net.URI;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.media.DevelopmentMediaPath;

import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentNewsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper.ArticleRow;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper.BlockItemRow;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper.BlockRow;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeMapper;
import org.springframework.transaction.annotation.Transactional;

/**
 * 发现页的图文内容（H1，docs/redesign/03-App实现任务计划.md §27，契约 contracts/openapi-content.yaml）。公开只读。
 *
 * <ul>
 *   <li>按城市展示：这个城市的内容 + 不分城市的知识；只给已发布、发布时间已到的。</li>
 *   <li>推荐频道两类都有，新发布的在前。</li>
 *   <li>“内容中提到”只给类型和稳定 ID（加录入时的名称），页面到各自的模块读真实数据。</li>
 * </ul>
 */
public class ContentReadService {

    static final int MAX_PAGE_SIZE = 50;
    static final int MAX_KEYWORD_LENGTH = 40;
    /** R6-3 相关内容：不传 limit 时给 3 篇，最多 6 篇。 */
    static final int DEFAULT_RELATED_LIMIT = 3;
    static final int MAX_RELATED_LIMIT = 6;
    private static final String CITY_CODE_PATTERN = "^[A-Z0-9]{4,16}$";

    private final ContentMapper mapper;
    private final KnowledgeMapper knowledge;
    private final ContentNewsMapper news;
    private final Clock clock;

    ContentReadService(ContentMapper mapper, KnowledgeMapper knowledge, ContentNewsMapper news, Clock clock) {
        this.mapper = mapper;
        this.knowledge = knowledge;
        this.news = news;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public ContentFeedView feed(String cityCode, String channelCode, int page, int size) {
        return feed(cityCode, channelCode, null, page, size);
    }

    @Transactional(readOnly = true)
    public ContentFeedView feed(String cityCode, String channelCode, String keyword, int page, int size) {
        return feed(cityCode, channelCode, keyword, page, size, null);
    }

    @Transactional(readOnly = true)
    public ContentFeedView feed(String cityCode, String channelCode, String keyword, int page, int size,
                                UUID leadArticleId) {
        String city = requireCity(cityCode);
        ContentFeedChannel channel = channelCode == null || channelCode.isBlank()
                ? ContentFeedChannel.RECOMMEND
                : parse(ContentFeedChannel.class, channelCode);
        if (page < 1 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("page is invalid");
        }
        String kind = channel == ContentFeedChannel.RECOMMEND ? null : channel.name();
        String term = searchTerm(keyword);
        boolean recommendKnowledge = channel == ContentFeedChannel.KNOWLEDGE && term == null;
        if (leadArticleId != null && (!recommendKnowledge || page == 1)) {
            throw new IllegalArgumentException("leadArticleId is only valid on subsequent knowledge pages");
        }
        OffsetDateTime now = now();
        long total = mapper.countFeed(city, kind, term, now);
        int offset = Math.multiplyExact(page - 1, size);
        // 首次浏览或刷新由服务端选首篇。翻页时沿用第一条的 ID，热度变化不打乱已加载的列表。
        UUID lead = leadArticleId;
        if (recommendKnowledge && lead == null && total > 1) {
            lead = KnowledgeRecommendation.pick(knowledge.candidates(city, now,
                    now.minusDays(KnowledgeRecommendation.WINDOW_DAYS), KnowledgeRecommendation.RECENT_LIMIT), now);
        }
        List<ArticleRow> rows;
        if (channel == ContentFeedChannel.VIDEO) {
            rows = mapper.findVideoFeedPage(city, kind, term, now, size, offset);
        } else if (lead != null) {
            rows = knowledge.featuredPage(city, now, lead, size, offset);
        } else {
            rows = mapper.findFeedPage(city, kind, term, now, size, offset);
        }
        List<ContentArticleCardView> items = rows.stream()
                .map(ContentReadService::card)
                .toList();
        return new ContentFeedView(channel, city, page, size, total, (long) page * size < total, List.of(), items);
    }

    /** 专栏按分类先过滤再分页。行业聚焦是独立的一条头条和至多五条简讯。 */
    @Transactional(readOnly = true)
    public ContentFeedView news(String cityCode, String category, String spotlight, int page, int size) {
        String city = requireCity(cityCode);
        if (page < 1 || size < 1 || size > MAX_PAGE_SIZE) throw new IllegalArgumentException("page is invalid");
        OffsetDateTime at = now();
        if (spotlight != null) {
            if (category != null || page != 1 || !List.of("LIVE", "PREVIEW").contains(spotlight)) {
                throw new IllegalArgumentException("invalid spotlight");
            }
            int limit = Math.min(size, 6);
            var items = news.spotlight(city, at, "PREVIEW".equals(spotlight), limit)
                    .stream().map(ContentReadService::card).toList();
            return new ContentFeedView(ContentFeedChannel.KNOWLEDGE, city, 1, limit, items.size(), false,
                    List.of(), items);
        }
        String section = parse(NewsCategory.class, category).name();
        long total = news.count(city, at, section);
        long offset = (long) (page - 1) * size;
        var items = news.inCategory(city, at, section, size, offset).stream().map(ContentReadService::card).toList();
        return new ContentFeedView(ContentFeedChannel.KNOWLEDGE, city, page, size, total, offset + size < total,
                List.of(), items);
    }

    @Transactional(readOnly = true)
    public ContentFeedView authorVideos(UUID videoId, String cityCode, int page, int size) {
        String city = requireCity(cityCode);
        if (videoId == null || page < 1 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("video or page is invalid");
        }
        OffsetDateTime now = now();
        long total = mapper.countAuthorVideos(videoId, city, now);
        // 合法的入口本身就是一件作品。下线、跨城和非用户视频统一按不可见处理。
        if (total == 0) {
            throw new ContentNotFoundException();
        }
        long offset = (long) (page - 1) * size;
        List<ContentArticleCardView> items = mapper.findAuthorVideos(videoId, city, now, size, offset)
                .stream().map(ContentReadService::card).toList();
        return new ContentFeedView(ContentFeedChannel.VIDEO, city, page, size, total, offset + size < total,
                List.of(), items);
    }

    private static String searchTerm(String keyword) {
        if (keyword == null) return null;
        String trimmed = keyword.strip();
        if (trimmed.codePointCount(0, trimmed.length()) > MAX_KEYWORD_LENGTH) {
            throw new IllegalArgumentException("keyword is too long");
        }
        String term = trimmed.replaceAll("(?U)\\s+", "");
        if (term.isEmpty()) throw new IllegalArgumentException("keyword is empty");
        return term.toLowerCase(Locale.ROOT);
    }

    // “没有这篇”是正常的回答，不让调用方的事务跟着回滚：收藏（S5-6）先按图文读、读不到再按视频读，
    // 都在收藏自己的事务里。
    @Transactional(readOnly = true, noRollbackFor = ContentNotFoundException.class)
    public ContentArticleView article(UUID articleId, String cityCode) {
        String city = requireCity(cityCode);
        if (articleId == null) {
            throw new IllegalArgumentException("article id is required");
        }
        ArticleRow row = mapper.findArticle(articleId, city, now());
        if (row == null) {
            throw new ContentNotFoundException();
        }
        Map<UUID, List<ContentBlockItemView>> items = new LinkedHashMap<>();
        for (BlockItemRow item : mapper.findBlockItems(articleId)) {
            items.computeIfAbsent(item.blockId(), id -> new ArrayList<>())
                    .add(new ContentBlockItemView(item.title(), blankToNull(item.text())));
        }
        List<ContentBlockView> blocks = new ArrayList<>();
        for (BlockRow block : mapper.findBlocks(articleId)) {
            ContentBlockType type = ContentBlockType.valueOf(block.blockType());
            // 1.3.0 配图：地址只给受控 HTTPS 的，没有时 url 为 null（页面决定显示不显示）。
            ContentBlockImageView image = type == ContentBlockType.IMAGE
                    ? new ContentBlockImageView(secureUrl(block.imageUrl()), block.imageAlt(),
                            blankToNull(block.imageCaption()))
                    : null;
            blocks.add(new ContentBlockView(type, block.text(), List.copyOf(items.getOrDefault(block.id(), List.of())),
                    image));
        }
        ContentArticleCardView card = card(row);
        return new ContentArticleView(card.articleId(), card.kind(), card.title(), card.author(), card.sponsored(),
                card.cityCode(), card.coverImage(), card.sample(), card.publishedAt(), card.newsCategory(), card.newsSource(), blocks,
                mapper.findRefs(articleId).stream()
                        .map(ref -> new ContentRefView(ContentRefType.valueOf(ref.refType()), ref.refId(), ref.title()))
                        .toList());
    }

    /**
     * R6-3 相关内容：“内容中提到”了这个对象（商品、活动、场馆、服务）的图文，只给这个城市能看到的、已发布的，
     * 新发布的在前。对象是否存在由它自己的模块判断：没人提到时 items 为空，不是 404。
     */
    @Transactional(readOnly = true)
    public ContentRelatedView related(String refTypeCode, UUID refId, String cityCode, Integer limit) {
        return related(refTypeCode, refId, cityCode, limit, false);
    }

    @Transactional(readOnly = true)
    public ContentRelatedView related(String refTypeCode, UUID refId, String cityCode, Integer limit,
                                      boolean includeVideos) {
        if (refTypeCode == null || refTypeCode.isBlank()) {
            throw new IllegalArgumentException("ref type is required");
        }
        ContentRefType refType = parse(ContentRefType.class, refTypeCode);
        if (refId == null) {
            throw new IllegalArgumentException("ref id is required");
        }
        String city = requireCity(cityCode);
        int size = limit == null ? DEFAULT_RELATED_LIMIT : limit;
        if (size < 1 || size > MAX_RELATED_LIMIT) {
            throw new IllegalArgumentException("limit is invalid");
        }
        if (includeVideos && refType != ContentRefType.PRODUCT) {
            throw new IllegalArgumentException("includeVideos requires a product");
        }
        var rows = includeVideos
                ? news.productMedia(refType.name(), refId, city, now(), size)
                : mapper.findMentioning(refType.name(), refId, city, now(), size);
        var items = rows.stream().map(ContentReadService::card).toList();
        return new ContentRelatedView(refType, refId, items);
    }

    // ---- 内部 ----

    private static ContentArticleCardView card(ArticleRow row) {
        ContentArticleKind kind = ContentArticleKind.valueOf(row.kind());
        ContentVideoSummaryView video = kind == ContentArticleKind.VIDEO
                ? new ContentVideoSummaryView(row.videoDurationSeconds(),
                        ContentVideoOrientation.valueOf(row.videoOrientation()))
                : null;
        return new ContentArticleCardView(row.id(), kind, row.title(),
                author(row.authorKind(), row.authorOrgId(), row.authorName(), row.authorAvatarUrl(), row.authorBio()),
                video, row.sponsored(), row.cityCode(), secureMedia(row.coverUrl(), row.title()), row.sample(),
                row.publishedAt(), row.newsCategory(), row.newsSource(), row.likeCount());
    }

    static ContentAuthorView author(String kind, UUID orgId, String name, String avatarUrl, String bio) {
        ContentAuthorKind type = ContentAuthorKind.valueOf(kind);
        return type == ContentAuthorKind.USER
                ? new ContentAuthorView(type, null, name, secureUrl(avatarUrl), blankToNull(bio))
                : new ContentAuthorView(type, orgId, name);
    }

    /** 只给带主机名的 HTTPS 图片地址，其余当没有封面。 */
    static ContentMediaView secureMedia(String url, String alt) {
        String secure = secureUrl(url);
        return secure == null ? null : new ContentMediaView(secure, alt);
    }

    /** 只认带主机名的 HTTPS 地址（图片和视频的播放地址），其余为 null。 */
    static String secureUrl(String url) {
        if (DevelopmentMediaPath.matches(url)) {
            return url;
        }
        if (url == null || url.isBlank()) {
            return null;
        }
        try {
            URI uri = URI.create(url.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getHost().isBlank()) {
                return null;
            }
            return uri.toString();
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    static String requireCity(String cityCode) {
        String city = cityCode == null ? "" : cityCode.trim();
        if (!city.matches(CITY_CODE_PATTERN)) {
            throw new IllegalArgumentException("city code is invalid");
        }
        return city;
    }

    static <E extends Enum<E>> E parse(Class<E> type, String code) {
        try {
            return Enum.valueOf(type, code.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException unknown) {
            throw new IllegalArgumentException("query value is invalid", unknown);
        }
    }

    static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
    }
}
