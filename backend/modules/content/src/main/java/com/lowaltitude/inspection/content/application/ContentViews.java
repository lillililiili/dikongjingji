package com.lowaltitude.inspection.content.application;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

// 对外的形状，字段与契约 contracts/openapi-content.yaml 逐个对应。

record ContentMediaView(String url, String alt) {
}

/** 作者或发布方。仅用户作品带公开头像与简介，账号 ID 不出现在响应中。 */
record ContentAuthorView(ContentAuthorKind kind, UUID organizationId, String name, String avatarUrl, String bio) {
    ContentAuthorView(ContentAuthorKind kind, UUID organizationId, String name) {
        this(kind, organizationId, name, null, null);
    }
}

/**
 * 瀑布流里的一张卡片（图文或视频）。cityCode 为 null 表示不分城市。coverImage 没有授权图片时为 null（页面用纯色块加标题）。
 * video 是视频卡片的时长和方向，图文为 null。
 */
record ContentArticleCardView(
        UUID articleId,
        ContentArticleKind kind,
        String title,
        ContentAuthorView author,
        ContentVideoSummaryView video,
        boolean sponsored,
        String cityCode,
        ContentMediaView coverImage,
        boolean sample,
        OffsetDateTime publishedAt,
        String newsCategory,
        String newsSource,
        long likeCount
) {
}

/** 一页发现内容：旧版客户端直接遍历 topics，兼容期固定返回空数组。 */
record ContentFeedView(
        ContentFeedChannel channel,
        String cityCode,
        int page,
        int size,
        long total,
        boolean hasMore,
        List<Void> topics,
        List<ContentArticleCardView> items
) {
}

record ContentBlockItemView(String title, String text) {
}

/**
 * 正文配图（1.3.0）：url 只给带主机名的 HTTPS 地址，没有授权图片时为 null（预览构建用画板图片，公开构建不显示这一块）；
 * alt 是替代文字，caption 是图下的说明（可以没有）。
 */
record ContentBlockImageView(String url, String alt, String caption) {
}

/**
 * 正文的一块：text、items、image 按 type 只有一个有内容（其余为 null / 空）。IMAGE 块只有 image。
 */
record ContentBlockView(ContentBlockType type, String text, List<ContentBlockItemView> items,
                        ContentBlockImageView image) {
}

/** “内容中提到”的一项：title 是录入时的名称，页面按 type + refId 读真实的名称、价格和状态。 */
record ContentRefView(ContentRefType type, UUID refId, String title) {
}

record ContentArticleView(
        UUID articleId,
        ContentArticleKind kind,
        String title,
        ContentAuthorView author,
        boolean sponsored,
        String cityCode,
        ContentMediaView coverImage,
        boolean sample,
        OffsetDateTime publishedAt,
        String newsCategory,
        String newsSource,
        List<ContentBlockView> blocks,
        List<ContentRefView> refs
) {
}

/**
 * R6-3 相关内容：提到某个对象（“内容中提到”里的类型 + 稳定 ID）的图文卡片，只给这个城市能看到的，新发布的在前。
 */
record ContentRelatedView(ContentRefType refType, UUID refId, List<ContentArticleCardView> items) {
}

// ---- 1.2.0 视频 ----

/** 卡片上的视频信息：时长（秒）和画面方向。 */
record ContentVideoSummaryView(int durationSeconds, ContentVideoOrientation orientation) {
}

/**
 * 视频详情，也是视频流里的一条。playUrl 只给带主机名的 HTTPS 地址，没有时为 null；refs 的第一项是视频挂的入口；
 * liked、followingAuthor 不登录时为 false。
 */
record ContentVideoView(
        UUID videoId,
        String title,
        ContentAuthorView author,
        boolean sponsored,
        String cityCode,
        ContentMediaView coverImage,
        boolean sample,
        OffsetDateTime publishedAt,
        int durationSeconds,
        ContentVideoOrientation orientation,
        String playUrl,
        String caption,
        List<String> tags,
        List<ContentRefView> refs,
        long likeCount,
        long commentCount,
        boolean liked,
        boolean followingAuthor
) {
}

/** 视频流的一段：prevCursor、nextCursor 为 null 表示那个方向没有了。 */
record ContentVideoPageView(
        String cityCode,
        ContentVideoFeed feed,
        List<ContentVideoView> items,
        String prevCursor,
        String nextCursor,
        boolean hasFollowedAuthors
) {
}

record ContentKnowledgeEngagementView(UUID articleId, long readerCount, long likeCount, boolean liked) {
}

record ContentVideoLikeView(UUID videoId, boolean liked, long likeCount) {
}

record ContentFollowView(UUID organizationId, boolean following) {
}

/** 一条视频的分享口令（1.5.0）。 */
record ContentVideoShareCodeView(UUID videoId, String code) {
}

/** 口令查到的视频：打开视频页要的编号和城市，加弹窗里显示的标题和封面。 */
record ContentShareCodeTargetView(String code, UUID videoId, String cityCode, String title, ContentMediaView coverImage) {
}

/** 一条评论：authorName 是打码后的显示名，或发布机构的名称（byAuthor）。mine 不登录时为 false。 */
record ContentCommentView(
        UUID commentId,
        UUID videoId,
        String authorName,
        boolean byAuthor,
        boolean mine,
        String text,
        OffsetDateTime createdAt
) {
}

record ContentCommentPageView(int page, int size, long total, boolean hasMore, List<ContentCommentView> items) {
}

/** 发评论的结果：created 为 false 表示同一个幂等键的重放。 */
record ContentCommentPosted(ContentCommentView comment, boolean created) {
}

record ContentCommentReportView(UUID commentId, ContentCommentReportReason reason, OffsetDateTime reportedAt) {
}

/** 举报的结果：created 为 false 表示这个账号举报过这一条了。 */
record ContentCommentReported(ContentCommentReportView report, boolean created) {
}

record ContentCommentHiddenView(UUID commentId, boolean hidden, OffsetDateTime hiddenAt) {
}

/**
 * 用户的一条视频投稿（1.6.0）。coverImage 没传封面时为 null；rejectReason 只有没通过的有；videoId 是通过后发布的视频
 * （已通过、已被下线的有）。
 */
record ContentVideoSubmissionView(
        UUID submissionId,
        ContentVideoSubmissionStatus status,
        String reviewMode,
        String cityCode,
        String title,
        String caption,
        ContentMediaView coverImage,
        int durationSeconds,
        ContentVideoOrientation orientation,
        String rejectReason,
        UUID videoId,
        OffsetDateTime submittedAt,
        OffsetDateTime reviewedAt
) {
}

record ContentVideoSubmissionPageView(int page, int size, long total, boolean hasMore,
                                      List<ContentVideoSubmissionView> items) {
}

/** 投稿：第一次是 created，同一个幂等键带同样内容重放不是。 */
record ContentVideoSubmitted(ContentVideoSubmissionView submission, boolean created) {
}

/** 运营端审核看到的一条投稿：比 App 上多投稿人（显示名，账号停用了为 null）和原始的视频、封面地址。 */
record OpsVideoSubmissionView(
        UUID submissionId,
        ContentVideoSubmissionStatus status,
        String reviewMode,
        String reviewReason,
        UUID accountId,
        String submitterName,
        String cityCode,
        String title,
        String caption,
        String videoUrl,
        String coverUrl,
        int durationSeconds,
        ContentVideoOrientation orientation,
        String rejectReason,
        UUID videoId,
        OffsetDateTime submittedAt,
        OffsetDateTime reviewedAt
) {
}

record OpsVideoSubmissionPageView(int page, int size, long total, boolean hasMore, long pendingCount,
                                  List<OpsVideoSubmissionView> items) {
}

