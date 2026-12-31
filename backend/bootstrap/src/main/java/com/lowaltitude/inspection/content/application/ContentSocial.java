package com.lowaltitude.inspection.content.application;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.ContentMapper;

/** 账号仅供服务端核权，作者对外只使用随机生成的作品身份。 */
final class ContentSocial {
    private ContentSocial() {}

    static final String VISIBLE = ContentMapper.VISIBLE.replace("#{now}", "now()").replace("#{cityCode}", ":city");

    record Stats(long likes, long readers, long comments, boolean hidden, UUID authorId, boolean mine, boolean following) {}
    record Totals(Map<UUID, Stats> items) {}
    record Work(UUID articleId, String kind, String title, String coverUrl, String cityCode, OffsetDateTime publishedAt, long likes) {}
    record Author(UUID authorId, String authorName, String avatarUrl, String bio, boolean mine, boolean following,
                  long fans, long follows, long likes, List<Work> items, long total, boolean hasMore) {}
    record Follow(UUID articleId, String cityCode, Boolean following) {}
    record Hide(UUID articleId, String cityCode, Boolean hidden) {}
    record Post(UUID articleId, String cityCode, String text, UUID parentId, UUID key) {}
    record Comment(UUID commentId, UUID articleId, String authorName, String avatarUrl, boolean mine, boolean byAuthor,
                   String text, OffsetDateTime createdAt, UUID parentId, String replyTo, boolean liked, long likeCount) {}
    record Comments(List<Comment> items, long total, boolean hasMore, boolean enabled) {}
    record Like(UUID articleId, String cityCode, UUID commentId, Boolean liked) {}
    record Reaction(boolean liked, long likeCount) {}
    record Report(UUID articleId, String cityCode, UUID commentId, String reason) {}
    record Notice(UUID id, String title, String body, OffsetDateTime createdAt, boolean read, UUID articleId,
                  String kind, String cityCode) {}
    record Inbox(List<Notice> items, long total, long unread, boolean hasMore) {}
    record Read(List<UUID> ids) {}
    record Unread(long unread) {}
    record Entry(String id, String type, UUID articleId, String kind, String authorKind, String title, UUID commentId, String body,
                 OffsetDateTime createdAt, boolean hidden, boolean closed, String reason, int version,
                 boolean enabled, int threadVersion) {}
    record Queue(List<Entry> items, long total, long pendingCount, boolean hasMore) {}
    record Action(String id, String action, Integer version) {}

    static long offset(int page, int size) {
        require(page >= 1 && size >= 1 && size <= 100);
        return (long) (page - 1) * size;
    }

    static void require(boolean valid) {
        if (!valid) throw new IllegalArgumentException("Invalid content interaction");
    }
}
