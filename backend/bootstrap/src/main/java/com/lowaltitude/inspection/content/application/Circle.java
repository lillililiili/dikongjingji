package com.lowaltitude.inspection.content.application;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/** 公开标识仅对应圈内档案。客户端不得传入认证、作者、热度或审核状态。 */
final class Circle {
    private Circle() {}

    record Profile(UUID userId, String name, String avatarUrl, String bio, String cityCode, String cityName,
                   List<String> skills, String equipment, List<String> works, boolean mine,
                   boolean following, boolean blocked, boolean verified, boolean certified, boolean isPilot,
                   int followers, int followingCount, boolean banned, int version) {}
    record Post(UUID id, String category, String categoryName, String title, String body, String cityCode,
                String cityName, List<String> images, String video, Profile author, String status, String budget,
                String workTime, String reason, OffsetDateTime createdAt, OffsetDateTime expiresAt,
                boolean pinned, boolean recommended, int likes, int comments, int favorites,
                boolean liked, boolean favorited, boolean mine, int version) {}
    record Comment(UUID id, UUID postId, Profile author, String body, OffsetDateTime createdAt, UUID parentId, boolean mine) {}
    record Category(String code, String label, boolean enabled) {}
    record Feed(List<Post> items, List<Category> categories, Profile me, boolean canPost, int page, int size,
                boolean hasMore, int unread, boolean canChat) {}
    record Detail(Post post, List<Comment> comments, int page, int size, boolean hasMore, boolean canChat) {}
    record Home(Profile profile, List<Post> items, int page, int size, boolean hasMore, boolean canChat, boolean canLink, boolean invitable) {}
    record People(List<Profile> items, int page, int size, boolean hasMore) {}
    record Filter(String category, String cityCode, String sort, String scope, String keyword) {}
    record EditProfile(String name, String avatarUrl, String bio, String cityCode, List<String> skills,
                       String equipment, List<String> works, Integer version, boolean publicConfirmed) {}
    record Save(UUID id, Integer version, String category, String title, String body, String cityCode,
                List<String> images, String video, String budget, String workTime, String expiresAt) {}
    record Reply(UUID postId, UUID parentId, String body) {}
    record Action(String action, UUID id, UUID userId, UUID commentId, String reason, Integer version, Boolean value,
                  UUID messageId) {}

    static void require(boolean condition) {
        if (!condition) throw new IllegalArgumentException("invalid circle request");
    }

    static void checkVersion(Integer expected, int actual) {
        if (expected == null || expected != actual) throw CircleGate.Error.CHANGED.failure();
    }

    static String kind(CircleIdentity.Actor actor) {
        return actor.pilot() ? "PILOT" : "CUSTOMER";
    }
}
