package com.lowaltitude.inspection.content.application;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/** 运营端只展示圈内身份与处理证据，不能通过工作账号反查个人账号。 */
final class CircleOpsViews {
    private CircleOpsViews() {}

    record Category(String code, String label, boolean enabled, int version, long posts) {}
    record Author(UUID userId, String name, boolean banned, int version) {}
    record User(UUID userId, String name, String cityName, String bio, boolean verified, boolean banned, String banReason, int version) {}
    record Post(UUID id, String title, String category, String categoryName, String cityName, String author,
                String status, OffsetDateTime createdAt, boolean pinned, boolean recommended, int version,
                long comments, String body, String reason, String workTime, String budget, OffsetDateTime expiresAt,
                List<String> images, String video) {}
    record Report(UUID id, String reporter, Author target, String type, UUID postId, UUID commentId,
                  Boolean commentHidden, Integer commentVersion, String excerpt, String image, String reason, String status,
                  OffsetDateTime createdAt, String resolution, int version) {}
    record Comment(UUID id, String author, String body, OffsetDateTime createdAt, boolean hidden, int version) {}
    record Change(String actorName, String action, String reason, OffsetDateTime createdAt, int version) {}
    record Pending(long circleReviews, long circleReports) {}
    record Queue(List<?> items, int page, int size, long total, boolean hasMore,
                 List<Category> categories, long pending, long reported) {}
    record Detail(Post post, List<Comment> items, int page, int size, long total, boolean hasMore, List<Change> history) {}
    record Command(String id, String action, Integer version, Boolean value, String reason, String label) {}
    record Result(boolean ok) {}
}
