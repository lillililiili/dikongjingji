package com.lowaltitude.inspection.content.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.Test;

/**
 * 没有可用的数据库测试容器，按现有做法检查 SQL 文本（H1 发现页内容）：只读、只用绑定参数；内容按城市可见性过滤；
 * 读出的列和行记录一一对应。再检查 V001 迁移脚本的约束。
 * 真实执行由一次性数据库上的迁移和开发种子检查覆盖。
 */
class ContentMapperContractTest {

    private static final String VISIBLE = "a.status = 'PUBLISHED' AND a.published_at <= #{now}"
            + " AND a.deleted_at IS NULL AND (a.news_expires_at IS NULL OR a.news_expires_at > #{now})"
            + " AND (a.city_code IS NULL OR a.city_code = #{cityCode})"
            + " AND NOT EXISTS ( SELECT 1 FROM identity_organization suspended"
            + " WHERE suspended.id = a.author_org_id AND suspended.listing_suspended )";

    @Test
    void organizationHomeAlsoHidesExpiredNews() {
        assertThat(normalized(ContentPublisherMapper.PUBLISHED))
                .contains("a.author_org_id = #{organizationId} AND " + VISIBLE);
    }

    @Test
    void everyStatementIsABoundSelect() {
        Map<String, String> statements = statements();

        assertThat(statements).hasSize(ContentMapper.class.getDeclaredMethods().length);
        assertThat(statements).hasSize(10);
        assertThat(statements.values()).allSatisfy(sql -> assertThat(normalized(sql))
                .startsWith("SELECT")
                .doesNotContain("${")
                .doesNotContain("INSERT")
                .doesNotContain("UPDATE")
                .doesNotContain("DELETE"));
    }

    @Test
    void authorVideosUseTheInternalAccountOfAVisibleVideoAndExposeOnlyCardColumns() {
        for (String method : List.of("countAuthorVideos", "findAuthorVideos")) {
            assertThat(normalized(sql(method))).contains(
                    "JOIN content_article source ON source.author_account_id = a.author_account_id",
                    "source.id = #{videoId}", "source.author_kind = 'USER'", "source.kind = 'VIDEO'",
                    "source.city_code = #{cityCode}", "source.status = 'PUBLISHED'", "source.published_at <= #{now}",
                    "source.deleted_at IS NULL", "a.author_kind = 'USER'", "a.deleted_at IS NULL",
                    normalized(ContentVideoMapper.VISIBLE_VIDEO));
        }
        assertThat(sql("findAuthorVideos")).startsWith(ContentMapper.ARTICLE_COLUMNS);
        assertThat(normalized(sql("findAuthorVideos")))
                .endsWith("ORDER BY a.published_at DESC, a.id DESC LIMIT #{limit} OFFSET #{offset}");
    }

    @Test
    void publicProfileIsJoinedByUserAccountAndSearchUsesTheDisplayedName() {
        String join = "LEFT JOIN content_user_profile p ON a.author_kind = 'USER' AND p.account_id = a.author_account_id";
        for (String method : List.of("findFeedPage", "findVideoFeedPage", "findAuthorVideos", "findArticle", "findMentioning")) {
            assertThat(normalized(sql(method))).as(method).contains(join, "p.avatar_url AS author_avatar_url",
                    "p.bio AS author_bio", "CASE WHEN btrim(p.nickname) <> '' THEN p.nickname ELSE a.author_name END AS author_name");
        }
        assertThat(normalized(ContentVideoMapper.VIDEO_COLUMNS)).contains(join, normalized(ContentMapper.AUTHOR_COLUMNS));
        for (String method : List.of("countFeed", "findFeedPage", "findVideoFeedPage")) {
            assertThat(normalized(sql(method))).as(method).contains(join, normalized(ContentMapper.FEED));
        }
        assertThat(ContentMapper.FEED).contains(ContentMapper.AUTHOR_NAME);
    }

    @Test
    void articlesAreOnlyReadWhenPublishedAlreadyAndShownInTheCity() {
        assertThat(normalized(ContentMapper.VISIBLE)).isEqualTo(VISIBLE);
        for (String method : List.of("countFeed", "findFeedPage", "findVideoFeedPage", "findArticle", "findMentioning")) {
            assertThat(normalized(sql(method))).as(method).contains(VISIBLE);
        }
        assertThat(normalized(sql("findFeedPage")))
                .contains("AND (CAST(#{kind} AS varchar) IS NULL OR a.kind = #{kind} OR (#{kind} = 'KNOWLEDGE' AND a.kind = 'CASE'))")
                .endsWith("ORDER BY a.published_at DESC, a.id DESC LIMIT #{limit} OFFSET #{offset}");
        assertThat(normalized(sql("findArticle"))).contains("WHERE a.id = #{articleId} AND " + VISIBLE)
                .endsWith("AND a.kind <> 'VIDEO'");
    }

    // 1.2.0：视频频道和视频流一样按运营排序再按发布时间；推荐频道仍按发布时间（视频和图文混排）。
    @Test
    void theVideoChannelIsOrderedLikeTheStream() {
        assertThat(normalized(sql("findVideoFeedPage")))
                .contains("AND (CAST(#{kind} AS varchar) IS NULL OR a.kind = #{kind} OR (#{kind} = 'KNOWLEDGE' AND a.kind = 'CASE'))")
                .endsWith("ORDER BY a.video_rank DESC, a.published_at DESC, a.id DESC LIMIT #{limit} OFFSET #{offset}");
        assertThat(normalized(sql("findFeedPage"))).doesNotContain("kind <> 'VIDEO'");
        assertThat(normalized(sql("findMentioning"))).contains(VISIBLE + " AND a.kind <> 'VIDEO' AND EXISTS");
    }

    @Test
    void newsAndProductLinksSharePublicationScopeBeforeSortingOrPaging() {
        for (Method method : ContentNewsMapper.class.getDeclaredMethods()) {
            if (!List.of("count", "inCategory", "spotlight", "productMedia").contains(method.getName())) continue;
            String statement = normalized(String.join(" ", method.getAnnotation(Select.class).value()));
            assertThat(statement).contains(VISIBLE).doesNotContain("${");
            if (method.getName().equals("spotlight")) {
                assertThat(statement).contains("a.news_headline", "NOT a.sponsored", "OR NOT a.sample", "LIMIT 1");
            } else if (method.getName().equals("productMedia")) {
                assertThat(statement).contains("r.ref_id = #{refId}", "r.ref_type = #{refType}", "LIMIT #{limit}");
            } else {
                assertThat(statement).contains("a.news_category = #{category}");
            }
        }
    }

    @Test
    void theV003MigrationAddsVideosWithoutTouchingPublishedOnes() throws Exception {
        String migration;
        try (var stream = getClass().getResourceAsStream("/db/migration/content/V003__content_video.sql")) {
            assertThat(stream).isNotNull();
            migration = normalized(new String(stream.readAllBytes(), StandardCharsets.UTF_8));
        }
        assertThat(migration)
                .contains("ALTER TABLE content_article DROP CONSTRAINT content_article_kind_check;")
                .contains("ADD CONSTRAINT ck_content_article_kind CHECK (kind IN ('CASE', 'KNOWLEDGE', 'VIDEO'))")
                .contains("ADD COLUMN video_duration_seconds integer CHECK (video_duration_seconds BETWEEN 1 AND 3600)")
                .contains("ADD COLUMN video_orientation varchar(16) CHECK (video_orientation IN ('PORTRAIT', 'LANDSCAPE'))")
                .contains("CHECK ((kind = 'VIDEO') = (video_duration_seconds IS NOT NULL AND video_orientation IS NOT NULL))")
                .contains("PRIMARY KEY (video_id, account_id)")
                .contains("PRIMARY KEY (account_id, organization_id)")
                .contains("body varchar(200) NOT NULL")
                .contains("UNIQUE (account_id, idempotency_key)")
                .contains("CHECK ((status = 'HIDDEN') = (hidden_at IS NOT NULL AND hidden_by IS NOT NULL))")
                .contains("PRIMARY KEY (comment_id, account_id)")
                .contains("reason varchar(16) NOT NULL CHECK (reason IN ('AD_SPAM', 'ABUSE', 'ILLEGAL', 'OTHER'))")
                .contains("video_orientation IN (" + codes("ContentVideoOrientation") + ")")
                .contains("reason IN (" + codes("ContentCommentReportReason") + ")")
                .contains("kind IN (" + codes("ContentArticleKind") + ")");
        // 不引用客服模块的表，不带数据。
        assertThat(migration).doesNotContain("REFERENCES support_").doesNotContain("INSERT INTO");
    }

    // S3-1 运营端：正文配图块、专题商家内容和改动记录；已发布的块和条目照旧满足新约束，不带数据。
    @Test
    void theV004MigrationAddsImageBlocksAndMerchantItems() throws Exception {
        String migration;
        try (var stream = getClass().getResourceAsStream("/db/migration/content/V004__content_ops.sql")) {
            assertThat(stream).isNotNull();
            migration = normalized(new String(stream.readAllBytes(), StandardCharsets.UTF_8));
        }
        assertThat(migration)
                .contains("ALTER TABLE content_article_block DROP CONSTRAINT content_article_block_block_type_check;")
                .contains("block_type IN (" + codes("ContentBlockType") + ")")
                .contains("CHECK ((block_type IN ('FACTS', 'STEPS', 'LIST', 'IMAGE')) = (text IS NULL))")
                .contains("ADD COLUMN image_url varchar(500) CHECK (image_url IS NULL OR image_url LIKE 'https://%')")
                .contains("CHECK ((block_type = 'IMAGE') = (image_alt IS NOT NULL))")
                .contains("ALTER TABLE content_topic_item DROP CONSTRAINT content_topic_item_item_type_check;")
                .contains("CHECK (item_type IN ('ACTIVITY', 'VENUE', 'ARTICLE', 'PRODUCT'))")
                .contains("CHECK ((item_type = 'PRODUCT') = (merchant_org_id IS NOT NULL AND merchant_name IS NOT NULL))")
                .contains("CREATE TABLE content_ops_change (")
                .contains("action varchar(16) NOT NULL CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE'))");
        assertThat(migration).doesNotContain("REFERENCES mall_").doesNotContain("INSERT INTO")
                .doesNotContain("DELETE FROM").doesNotContain("UPDATE content_");
    }

    // R6-3 相关内容：提到这个对象（类型和 ID 都要对上）的、城市可见的内容，新发布的在前，有上限。
    @Test
    void relatedContentIsFoundThroughTheMentions() {
        assertThat(normalized(sql("findMentioning")))
                .contains("WHERE " + VISIBLE + " AND a.kind <> 'VIDEO' AND EXISTS ( SELECT 1 FROM content_article_ref r"
                        + " WHERE r.article_id = a.id AND r.ref_type = #{refType} AND r.ref_id = #{refId} )")
                .endsWith("ORDER BY a.published_at DESC, a.id DESC LIMIT #{limit}");
        assertThat(aliases(sql("findMentioning"))).containsExactlyElementsOf(fields(ContentMapper.ArticleRow.class));
    }

    @Test
    void theV002MigrationOnlyAddsTheMentionLookupIndex() throws Exception {
        String migration;
        try (var stream = getClass().getResourceAsStream("/db/migration/content/V002__content_ref_lookup.sql")) {
            assertThat(stream).isNotNull();
            migration = normalized(new String(stream.readAllBytes(), StandardCharsets.UTF_8));
        }
        assertThat(migration)
                .isEqualTo("CREATE INDEX idx_content_article_ref_target ON content_article_ref (ref_type, ref_id);");
    }

    @Test
    void blocksItemsAndRefsKeepTheirOrder() {
        assertThat(normalized(sql("findBlocks")))
                .contains("WHERE b.article_id = #{articleId}")
                .endsWith("ORDER BY b.sort_order ASC");
        assertThat(normalized(sql("findBlockItems")))
                .contains("JOIN content_article_block b ON b.id = i.block_id")
                .endsWith("ORDER BY b.sort_order ASC, i.sort_order ASC");
        assertThat(normalized(sql("findRefs"))).endsWith("WHERE r.article_id = #{articleId} ORDER BY r.sort_order ASC");
    }

    // 文本块拼接时两段之间漏掉空白，会把关键字粘在一起（巡检目录出过 "1FROM"）。
    @Test
    void assembledQueriesKeepTheirKeywordsApart() {
        assertThat(statements().values()).allSatisfy(sql -> assertThat(sql)
                .doesNotContainPattern("[0-9a-z_)]FROM ")
                .doesNotContainPattern("[0-9a-z_)]WHERE ")
                .doesNotContainPattern("[0-9a-z_)]AND ")
                .doesNotContainPattern("[0-9a-z_)]ORDER BY"));
    }

    // 列别名按下划线转驼峰后正好是行记录的字段，顺序也一致（MyBatis 按构造参数映射）。
    @Test
    void selectedColumnsMatchTheRowRecordsInOrder() {
        assertThat(aliases(ContentMapper.ARTICLE_COLUMNS)).containsExactlyElementsOf(fields(ContentMapper.ArticleRow.class));
        assertThat(aliases(sql("findBlocks"))).containsExactlyElementsOf(fields(ContentMapper.BlockRow.class));
        assertThat(aliases(sql("findBlockItems"))).containsExactlyElementsOf(fields(ContentMapper.BlockItemRow.class));
        assertThat(aliases(sql("findRefs"))).containsExactlyElementsOf(fields(ContentMapper.RefRow.class));
    }

    @Test
    void migrationKeepsTheRulesInTheDatabase() throws Exception {
        String migration = normalized(migration());

        assertThat(migration)
                .contains("kind varchar(16) NOT NULL CHECK (kind IN ('CASE', 'KNOWLEDGE'))")
                .contains("author_org_id uuid REFERENCES identity_organization(id) ON DELETE RESTRICT")
                .contains("CONSTRAINT ck_content_article_author CHECK ((author_kind = 'PLATFORM') = (author_org_id IS NULL))")
                .contains("CONSTRAINT ck_content_article_case_author CHECK (kind <> 'CASE' OR author_kind IN ('PROVIDER', 'MERCHANT'))")
                .contains("CONSTRAINT ck_content_article_sponsored CHECK (author_kind <> 'MERCHANT' OR sponsored)")
                .contains("CONSTRAINT ck_content_article_city CHECK (kind = 'KNOWLEDGE' OR city_code IS NOT NULL)")
                .contains("CONSTRAINT ck_content_article_published CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)")
                .contains("UNIQUE (article_id, sort_order)")
                .contains("CONSTRAINT ck_content_article_block_text CHECK ((block_type IN ('FACTS', 'STEPS', 'LIST')) = (text IS NULL))")
                .contains("PRIMARY KEY (block_id, sort_order)")
                .contains("UNIQUE (article_id, ref_type, ref_id)")
                .contains("CONSTRAINT ck_content_topic_publisher CHECK ((publisher_kind = 'PLATFORM') = (publisher_org_id IS NULL))")
                .contains("CONSTRAINT ck_content_topic_dates CHECK (ends_on >= starts_on)")
                .contains("UNIQUE (topic_id, item_type, item_id)");
        // 提到的对象和专题挂的活动、场馆不引用别的模块的表；迁移不带数据。
        assertThat(migration).doesNotContain("REFERENCES activity").doesNotContain("REFERENCES venue")
                .doesNotContain("REFERENCES mall_").doesNotContain("REFERENCES pro_service")
                .doesNotContain("REFERENCES inspection_").doesNotContain("INSERT INTO");
    }

    @Test
    void migrationCodesAreTheServiceEnums() throws Exception {
        String migration = normalized(migration());

        assertThat(migration)
                // V001 只有图文两类，VIDEO 由 V003 加上（theV003MigrationAddsVideosWithoutTouchingPublishedOnes）。
                .contains("kind IN ('CASE', 'KNOWLEDGE')")
                // V001 是最初的三类作者，USER 由 V015 加上（只给作者，专题发布方没有用户）。
                .contains("author_kind IN ('PROVIDER', 'MERCHANT', 'PLATFORM')")
                .contains("publisher_kind IN ('PROVIDER', 'MERCHANT', 'PLATFORM')")
                // V001 是最初的七种，IMAGE 由 V004 加上（theV004MigrationAddsImageBlocksAndMerchantItems）。
                .contains("block_type IN ('PARAGRAPH', 'HEADING', 'FACTS', 'STEPS', 'LIST', 'TIP', 'NOTICE')")
                .contains("ref_type IN (" + codes("ContentRefType") + ")")
                .contains("item_type IN ('ACTIVITY', 'VENUE', 'ARTICLE')");
    }

    @Test
    void theV015MigrationAddsUserAuthorsOnlyForVideos() throws Exception {
        String migration;
        try (var stream = getClass().getResourceAsStream("/db/migration/content/V015__content_video_submission.sql")) {
            assertThat(stream).isNotNull();
            migration = normalized(new String(stream.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
        }

        assertThat(migration)
                .contains("CHECK (author_kind IN (" + codes("ContentAuthorKind") + "))")
                .contains("CHECK ((author_kind IN ('PLATFORM', 'USER')) = (author_org_id IS NULL))")
                .contains("CHECK ((author_kind = 'USER') = (author_account_id IS NOT NULL) AND (author_kind <> 'USER' OR kind = 'VIDEO'))")
                .contains("status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'REMOVED')")
                .contains("AND a.author_kind <> 'USER'")
                // 退回的投稿被投稿人删掉时状态变 WITHDRAWN，原因留着，约束不能拦。
                .contains("(status <> 'REJECTED' OR reject_reason IS NOT NULL) AND (status NOT IN ('PENDING', 'APPROVED', 'REMOVED') OR reject_reason IS NULL)")
                .doesNotContain("INSERT INTO");
    }

    // 这些枚举在应用层包内可见，这里按名字取。
    private static String codes(String enumName) throws ClassNotFoundException {
        Object[] values = Class.forName("com.lowaltitude.inspection.content.application." + enumName).getEnumConstants();
        return Arrays.stream(values).map(value -> "'" + ((Enum<?>) value).name() + "'").collect(Collectors.joining(", "));
    }

    private static List<String> aliases(String select) {
        String columns = normalized(select);
        // 卡片的点赞数来自两个相关子查询，外层列结束于主表而非第一个子查询的 FROM。
        int end = columns.indexOf(" FROM content_article a ");
        columns = columns.substring(columns.indexOf("SELECT ") + "SELECT ".length(),
                end < 0 ? columns.indexOf(" FROM ") : end);
        return Arrays.stream(columns.split(","))
                .map(String::trim)
                .map(column -> column.contains(" ")
                        ? column.substring(column.lastIndexOf(' ') + 1)
                        : column.substring(column.indexOf('.') + 1))
                .map(ContentMapperContractTest::camel)
                .toList();
    }

    private static String camel(String snake) {
        StringBuilder camel = new StringBuilder();
        boolean upper = false;
        for (char c : snake.toCharArray()) {
            if (c == '_') {
                upper = true;
            } else {
                camel.append(upper ? Character.toUpperCase(c) : c);
                upper = false;
            }
        }
        return camel.toString();
    }

    private static List<String> fields(Class<? extends Record> type) {
        return Arrays.stream(type.getRecordComponents()).map(RecordComponent::getName).toList();
    }

    private static Map<String, String> statements() {
        Map<String, String> statements = new LinkedHashMap<>();
        for (Method method : ContentMapper.class.getDeclaredMethods()) {
            Select select = method.getAnnotation(Select.class);
            if (select != null) {
                statements.put(method.getName(), String.join("\n", select.value()));
            }
        }
        return statements;
    }

    private static String sql(String methodName) {
        String sql = statements().get(methodName);
        assertThat(sql).as(methodName).isNotNull();
        return sql;
    }

    private String migration() throws Exception {
        try (var stream = getClass().getResourceAsStream("/db/migration/content/V001__content.sql")) {
            assertThat(stream).isNotNull();
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    /** 去掉注释、把连续空白并成一个空格，换行和缩进的调整不影响断言。 */
    private static String normalized(String sql) {
        return Arrays.stream(sql.split("\n"))
                .map(line -> line.contains("--") ? line.substring(0, line.indexOf("--")) : line)
                .collect(Collectors.joining(" "))
                .replaceAll("\\s+", " ")
                .trim();
    }
}
