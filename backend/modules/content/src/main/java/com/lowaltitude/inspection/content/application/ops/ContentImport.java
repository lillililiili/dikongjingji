package com.lowaltitude.inspection.content.application.ops;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * 批量导入（contracts/openapi-ops-import.yaml 的 CONTENT 类，模板 07–07f）交给内容模块写的图文、视频、正文段落、
 * “内容中提到”和专题。校验（必填、长度、枚举、编号引用、机构）在导入工具里做完；ID 由导入工具的对照表定
 * （第二次导入同一编号是更新）。编码都是字符串（和模板一致），这里再按库的约束兜底。
 */
public final class ContentImport {

    /**
     * 改动记录里批量导入的动作（迁移 V007 放开了 CHECK）。运营端契约 openapi-ops-content.yaml 1.0.0 的 action 枚举
     * 还没有它，所以暂不进 OpsContentAction。
     */
    public static final String ACTION_IMPORT = "IMPORT";

    private ContentImport() {
    }

    /**
     * 一篇图文（kind CASE、KNOWLEDGE）或视频（kind VIDEO）。blocks、mentions 为 null 表示这一批没带那张表，原有的不动；
     * 给了（可以是空的）就整份替换。publishedAt 在 PUBLISHED 时必填。sample 一律写 false。
     */
    public record Article(UUID articleId, String reference, String kind, String title, String authorKind,
                          UUID authorOrganizationId, String authorName, boolean sponsored, String cityCode,
                          String coverUrl, String videoUrl, Integer videoDurationSeconds, String videoOrientation,
                          String videoCaption, List<String> videoTags, String status, OffsetDateTime publishedAt,
                          List<Block> blocks, List<Mention> mentions) {
    }

    /** 正文一段：带文字的（PARAGRAPH、HEADING、TIP、NOTICE）items 为空；带条目的（FACTS、STEPS、LIST）text 为空。 */
    public record Block(int sortOrder, String blockType, String text, List<BlockItem> items) {
    }

    public record BlockItem(int sortOrder, String title, String text) {
    }

    /** “内容中提到”：类型 + 库里对象的 ID + 显示名快照。 */
    public record Mention(int sortOrder, String refType, UUID targetId, String title) {
    }

    /** 一个专题。items 为 null 表示这一批没带 07f 表，原有的不动；给了就整份替换。 */
    public record Topic(UUID topicId, String reference, String title, String subtitle, String publisherKind,
                        UUID publisherOrganizationId, String publisherName, String cityCode, LocalDate startsOn,
                        LocalDate endsOn, String coverUrl, String status, List<TopicItem> items) {
    }

    /** 专题条目：ACTIVITY、VENUE、ARTICLE（商家内容 PRODUCT 不在导入模板里）。 */
    public record TopicItem(int sortOrder, String itemType, UUID targetId) {
    }

    public enum Kind {
        ARTICLE,
        TOPIC
    }

    /** 写好的一个对象：reference 是模板里的编号，created 表示新建还是更新。 */
    public record Written(Kind kind, String reference, UUID targetId, boolean created) {
    }
}
