package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.ContentVideoSubmissionService.requireAccount;
import static com.lowaltitude.inspection.content.application.ContentVideoSubmissionService.requirePage;
import static com.lowaltitude.inspection.content.application.ContentVideoSubmissionService.text;
import static com.lowaltitude.inspection.content.application.ContentVideoSubmissionStatus.APPROVED;
import static com.lowaltitude.inspection.content.application.ContentVideoSubmissionStatus.PENDING;
import static com.lowaltitude.inspection.content.application.ContentVideoSubmissionStatus.REJECTED;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.ContentException.Error;
import com.lowaltitude.inspection.content.application.ops.ContentOpsPorts;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentOpsMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.ContentVideoSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeSubmissionMapper;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeSubmissionMapper.Row;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.springframework.transaction.annotation.Transactional;

/** 审核前只写投稿表。审核通过后复用普通知识的正文块、城市过滤、搜索与收藏。 */
public class KnowledgeSubmissionService {
    static final int MAX_IMAGES = 9;
    static final int MAX_BODY = 3000;
    static final int MAX_TITLE = 60;
    private static final int BLOCK_SIZE = 500;

    private final KnowledgeSubmissionMapper mapper;
    private final ContentVideoSubmissionMapper submitters;
    private final ContentOpsMapper articles;
    private final ContentOpsPorts.Cities cities;
    private final ContentPorts.UploadedMedia media;
    private final ContentPorts.Profiles profiles;
    private final ContentTextFilter filter;

    KnowledgeSubmissionService(KnowledgeSubmissionMapper mapper, ContentVideoSubmissionMapper submitters,
                               ContentOpsMapper articles, ContentOpsPorts.Cities cities, ContentPorts.UploadedMedia media,
                               ContentPorts.Profiles profiles, ContentTextFilter filter) {
        this.mapper = mapper;
        this.submitters = submitters;
        this.articles = articles;
        this.cities = cities;
        this.media = media;
        this.profiles = profiles;
        this.filter = filter;
    }

    public record Draft(String cityCode, String title, String coverUrl, String body, List<String> imageUrls) {}
    public record View(UUID submissionId, ContentVideoSubmissionStatus status, String cityCode, String title,
                       String coverUrl, String body, List<String> imageUrls, String rejectReason, UUID articleId,
                       OffsetDateTime submittedAt, OffsetDateTime reviewedAt, String authorName) {}
    public record Result(View submission, boolean created) {}
    public record Page(int page, int size, long total, boolean hasMore, long pendingCount, List<View> items) {}

    @Transactional
    public Result submit(ContentActor actor, UUID key, Draft input) {
        UUID account = requireAccount(actor);
        if (key == null || input == null || input.body() == null) throw new IllegalArgumentException("invalid submission");
        String city = ContentReadService.requireCity(input.cityCode());
        String title = text(input.title(), MAX_TITLE, true);
        String body = text(input.body().replace("\r\n", "\n"), MAX_BODY, true);
        String cover = image(input.coverUrl());
        List<String> images = input.imageUrls() == null ? List.of() : input.imageUrls();
        if (images.size() > MAX_IMAGES) throw new IllegalArgumentException("too many images");
        String urls = String.join("\n", images.stream().map(this::image).toList());

        submitters.lockSubmitter(account);
        Row prior = mapper.findByKey(account, key);
        if (prior != null) {
            if (!prior.cityCode().equals(city) || !prior.title().equals(title) || !prior.coverUrl().equals(cover)
                    || !prior.body().equals(body) || !prior.images().equals(urls) || "WITHDRAWN".equals(prior.status())) {
                throw new ContentException(Error.IDEMPOTENCY_CONFLICT);
            }
            return new Result(view(prior), false);
        }
        requireCity(city);
        if (filter.blocks(title) || filter.blocks(body)) throw new ContentException(Error.SUBMISSION_BLOCKED);
        if (mapper.count(account, PENDING.name()) >= ContentVideoSubmissionService.MAX_PENDING) {
            throw new ContentException(Error.SUBMISSION_TOO_MANY);
        }
        Row row = new Row(UUID.randomUUID(), account, city, title, cover, body, urls, PENDING.name(),
                null, null, now(), null);
        mapper.insert(row, key);
        return new Result(view(row), true);
    }

    private void requireCity(String city) {
        if (cities.cityName(city).isEmpty()) throw new IllegalArgumentException("invalid city");
    }

    private String image(String url) {
        String value = text(url, 500, true);
        if (value.contains("\n") || ContentReadService.secureUrl(value) == null || !media.isUploaded(value, false)) {
            throw new IllegalArgumentException("invalid image");
        }
        return value;
    }

    @Transactional(readOnly = true)
    public Page mine(ContentActor actor, int page, int size) {
        return page(requireAccount(actor), null, page, size);
    }

    public long pendingForReview() {
        return mapper.count(null, PENDING.name());
    }

    @Transactional(readOnly = true)
    public Page reviewList(String status, int page, int size) {
        String code = status == null || status.isBlank() ? null
                : ContentReadService.parse(ContentVideoSubmissionStatus.class, status).name();
        return page(null, code, page, size);
    }

    private Page page(UUID account, String status, int page, int size) {
        requirePage(page, size);
        long total = mapper.count(account, status);
        List<View> rows = mapper.page(account, status, size, (long) (page - 1) * size)
                .stream().map(this::view).toList();
        return new Page(page, size, total, (long) page * size < total, mapper.count(account, PENDING.name()), rows);
    }

    @Transactional
    public View withdraw(ContentActor actor, UUID id) {
        UUID account = requireAccount(actor);
        Row row = mapper.lock(id);
        if (row == null || !row.accountId().equals(account)) throw new ContentNotFoundException();
        OffsetDateTime at = now();
        if (APPROVED.name().equals(row.status())) mapper.offline(row.articleId(), at);
        mapper.withdraw(id, at);
        return view(row);
    }

    @Transactional
    public View approve(UUID id, UUID operator) {
        Row row = lockFor(id, PENDING);
        requireCity(row.cityCode());
        UUID article = UUID.randomUUID();
        OffsetDateTime at = now();
        mapper.publish(row, article, author(row), at);
        int order = 0;
        for (String para : row.body().split("\n")) {
            if (para.isBlank()) continue;
            // 按 Unicode 码点分段，避免截断表情或超出正文块的 varchar(500)。
            for (int start = 0; start < para.length();) {
                int end = para.offsetByCodePoints(start, Math.min(BLOCK_SIZE, para.codePointCount(start, para.length())));
                articles.insertBlock(UUID.randomUUID(), article, order++, ContentBlockType.PARAGRAPH.name(),
                        para.substring(start, end), null, null, null);
                start = end;
            }
        }
        for (String url : images(row)) {
            articles.insertBlock(UUID.randomUUID(), article, order++, ContentBlockType.IMAGE.name(),
                    null, url, row.title(), null);
        }
        mapper.review(id, operator, at, APPROVED.name(), article, null);
        return view(mapper.lock(id));
    }

    @Transactional
    public View reject(UUID id, String reason, UUID operator) {
        String why = text(reason, ContentVideoSubmissionService.MAX_REASON, true);
        lockFor(id, PENDING);
        mapper.review(id, operator, now(), REJECTED.name(), null, why);
        return view(mapper.lock(id));
    }

    @Transactional
    public View remove(UUID id, UUID operator) {
        Row row = lockFor(id, APPROVED);
        OffsetDateTime at = now();
        mapper.offline(row.articleId(), at);
        mapper.remove(id, operator, at);
        return view(mapper.lock(id));
    }

    private Row lockFor(UUID id, ContentVideoSubmissionStatus expected) {
        Row row = mapper.lock(id);
        if (row == null) throw new OpsException(ContentVideoReviewError.NOT_FOUND);
        if (!expected.name().equals(row.status())) throw new OpsException(KnowledgeReviewError.STATUS_CONFLICT);
        return row;
    }

    private String author(Row row) {
        return ContentVideoService.maskedName(profiles.displayName(row.accountId()).orElse(null));
    }

    private static List<String> images(Row row) {
        return row.images().isEmpty() ? List.of() : List.of(row.images().split("\n"));
    }

    private View view(Row row) {
        return new View(row.id(), ContentVideoSubmissionStatus.valueOf(row.status()), row.cityCode(), row.title(),
                row.coverUrl(), row.body(), images(row), row.rejectReason(), row.articleId(),
                row.createdAt(), row.reviewedAt(), author(row));
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }
}
