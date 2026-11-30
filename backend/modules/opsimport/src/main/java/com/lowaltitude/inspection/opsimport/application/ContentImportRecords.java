package com.lowaltitude.inspection.opsimport.application;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.opsimport.application.ImportTables.Row;
import com.lowaltitude.inspection.opsimport.application.OpsImportPorts.Organization;

/**
 * 批量导入 CONTENT 类交给内容模块写的图文、视频、正文段落、“内容中提到”和专题（模板 07–07f）。图文、专题的 ID 由编号对照表定
 * （第二次导入同一编号是更新）；blocks、mentions、items 为 null 表示这一批没带那张表，原有的不动，给了就整份替换。
 * “内容中提到”和专题条目里引用的对象在装配时已换成库里的 ID（填的是编号时查对照表，填的是 UUID 直接用）。
 */
public final class ContentImportRecords {

    private ContentImportRecords() {
    }

    public record Batch(List<Article> articles, List<Topic> topics) {
    }

    public record Article(UUID articleId, String reference, String kind, String title, String authorKind,
                          UUID authorOrganizationId, String authorName, boolean sponsored, String cityCode,
                          String coverUrl, String videoUrl, Integer videoDurationSeconds, String videoOrientation,
                          String videoCaption, List<String> videoTags, String status, OffsetDateTime publishedAt,
                          List<Block> blocks, List<Mention> mentions) {
    }

    public record Block(int sortOrder, String blockType, String text, List<BlockItem> items) {
    }

    public record BlockItem(int sortOrder, String title, String text) {
    }

    public record Mention(int sortOrder, String refType, UUID targetId, String title) {
    }

    public record Topic(UUID topicId, String reference, String title, String subtitle, String publisherKind,
                        UUID publisherOrganizationId, String publisherName, String cityCode, LocalDate startsOn,
                        LocalDate endsOn, String coverUrl, String status, List<TopicItem> items) {
    }

    public record TopicItem(int sortOrder, String itemType, UUID targetId) {
    }

    static Batch assemble(ImportValidator.Result result, ImportIds ids) {
        ImportTables tables = result.tables();
        Map<String, Organization> organizations = result.organizations();
        List<Row> articles = tables.rows(ImportTemplates.ARTICLES);
        Map<String, UUID> articleIds = ids.resolve(OpsImportRefKind.ARTICLE,
                articles.stream().map(row -> row.get("article_ref")).toList());
        Map<String, List<Row>> blocksByArticle = ImportRows.group(tables.rows(ImportTemplates.ARTICLE_BLOCKS),
                "article_ref");
        Map<String, List<Row>> itemsByBlock = ImportRows.group(tables.rows(ImportTemplates.ARTICLE_BLOCK_ITEMS),
                "block_ref");
        Map<String, List<Row>> mentionsByArticle = ImportRows.group(tables.rows(ImportTemplates.ARTICLE_REFS),
                "article_ref");
        boolean blocksGiven = tables.has(ImportTemplates.ARTICLE_BLOCKS);
        boolean mentionsGiven = tables.has(ImportTemplates.ARTICLE_REFS);
        List<Article> articleRecords = new ArrayList<>();
        for (Row row : articles) {
            String ref = row.get("article_ref");
            articleRecords.add(new Article(articleIds.get(ref), ref, row.get("kind"), row.get("title"),
                    row.get("author_kind"), organization(organizations, row, "author_organization_code"),
                    row.get("author_name"), row.bool("sponsored"), ImportRows.blankToNull(row.get("city_code")),
                    ImportRows.blankToNull(row.get("cover_url")), ImportRows.blankToNull(row.get("video_url")),
                    row.integer("video_duration_seconds"), ImportRows.blankToNull(row.get("video_orientation")),
                    ImportRows.blankToNull(row.get("video_caption")), ImportTemplates.split(row.get("video_tags")),
                    row.get("status"), ActivityImportRecords.dateTime(row, "published_at"),
                    blocksGiven ? blocksByArticle.getOrDefault(ref, List.of()).stream()
                            .map(block -> new Block(block.sortOrder("sort_order"), block.get("block_type"),
                                    ImportRows.blankToNull(block.get("text")),
                                    itemsByBlock.getOrDefault(block.get("block_ref"), List.of()).stream()
                                            .map(item -> new BlockItem(item.sortOrder("sort_order"), item.get("title"),
                                                    ImportRows.blankToNull(item.get("text"))))
                                            .toList()))
                            .toList() : null,
                    mentionsGiven ? mentionsByArticle.getOrDefault(ref, List.of()).stream()
                            .map(mention -> new Mention(mention.sortOrder("sort_order"), mention.get("ref_type"),
                                    existing(ids, refKind(mention.get("ref_type")), mention.get("ref_key"), Map.of()),
                                    mention.get("title")))
                            .toList() : null));
        }

        List<Row> topics = tables.rows(ImportTemplates.TOPICS);
        Map<String, UUID> topicIds = ids.resolve(OpsImportRefKind.TOPIC,
                topics.stream().map(row -> row.get("topic_ref")).toList());
        Map<String, List<Row>> itemsByTopic = ImportRows.group(tables.rows(ImportTemplates.TOPIC_ITEMS), "topic_ref");
        boolean itemsGiven = tables.has(ImportTemplates.TOPIC_ITEMS);
        List<Topic> topicRecords = new ArrayList<>();
        for (Row row : topics) {
            String ref = row.get("topic_ref");
            topicRecords.add(new Topic(topicIds.get(ref), ref, row.get("title"), ImportRows.blankToNull(row.get("subtitle")),
                    row.get("publisher_kind"), organization(organizations, row, "publisher_organization_code"),
                    row.get("publisher_name"), row.get("city_code"),
                    LocalDate.parse(row.get("starts_on"), ImportTemplates.DATE),
                    LocalDate.parse(row.get("ends_on"), ImportTemplates.DATE),
                    ImportRows.blankToNull(row.get("cover_url")), row.get("status"),
                    itemsGiven ? itemsByTopic.getOrDefault(ref, List.of()).stream()
                            .map(item -> new TopicItem(item.sortOrder("sort_order"), item.get("item_type"),
                                    existing(ids, refKind(item.get("item_type")), item.get("item_key"), articleIds)))
                            .toList() : null));
        }
        return new Batch(articleRecords, topicRecords);
    }

    private static UUID organization(Map<String, Organization> organizations, Row row, String column) {
        return row.has(column) ? organizations.get(row.get(column)).id() : null;
    }

    private static OpsImportRefKind refKind(String type) {
        return switch (type) {
            case "INSPECTION_SERVICE" -> OpsImportRefKind.INSPECTION_SERVICE;
            case "PRO_SERVICE" -> OpsImportRefKind.PRO_SERVICE;
            case "PRODUCT" -> OpsImportRefKind.PRODUCT;
            case "ACTIVITY" -> OpsImportRefKind.ACTIVITY;
            case "VENUE" -> OpsImportRefKind.VENUE;
            case "ARTICLE" -> OpsImportRefKind.ARTICLE;
            default -> throw new OpsImportException(OpsImportException.Error.HAS_ISSUES);
        };
    }

    /** 同一批里的编号优先（专题引用本批的图文），再查对照表或 UUID；找不到按“再校验不通过”处理。 */
    private static UUID existing(ImportIds ids, OpsImportRefKind kind, String key, Map<String, UUID> inBatch) {
        UUID local = inBatch.get(key);
        if (local != null) {
            return local;
        }
        return ids.existing(kind, key).orElseThrow(() -> new OpsImportException(OpsImportException.Error.HAS_ISSUES));
    }
}
