package com.lowaltitude.inspection.content.application;

import java.util.UUID;

/** 投稿自动审核。只有全部素材明确通过才能返回 PASS，WAIT 须给出可恢复的任务号。 */
@FunctionalInterface
public interface VideoAutoReview {
    Result inspect(Item item);

    record Item(UUID submissionId, String title, String caption, String videoUrl, String coverUrl, String taskId) {}

    record Result(Decision decision, String taskId) {}

    enum Decision { PASS, REVIEW, WAIT, UNAVAILABLE }
}
