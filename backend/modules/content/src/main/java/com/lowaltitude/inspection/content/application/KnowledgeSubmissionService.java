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
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeSubmissionMapper.ReviewFilter;
import com.lowaltitude.inspection.content.infrastructure.persistence.KnowledgeSubmissionMapper.Row;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.common.OpsText;
import org.springframework.scheduling.annotation.Scheduled;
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

    public record Draft(String cityCode, String title, String coverUrl, String body, List<String> imageUrls,
                        String category, String source, String originalAuthor, String sourceUrl, UUID proofId,
                        Boolean aiGenerated, Boolean rightsConfirmed, Integer draftRevision, UUID revisionOf) {}
    public record Saved(UUID id, int revision, OffsetDateTime updatedAt, Draft draft) {}
    public record View(UUID submissionId, ContentVideoSubmissionStatus status, String cityCode, String title,
                       String coverUrl, String body, List<String> imageUrls, String rejectReason, UUID articleId,
                       OffsetDateTime submittedAt, OffsetDateTime reviewedAt, String authorName, String category,
                       String source, String originalAuthor, String sourceUrl, boolean hasProof,
                       Boolean aiGenerated, UUID revisionOf) {}
    public record Result(View submission, boolean created) {}
    public record Page(int page, int size, long total, boolean hasMore, long pendingCount, List<View> items) {}

    @Transactional
    public Result submit(ContentActor actor, UUID key, Draft input) {
        UUID account = requireAccount(actor);
        if (key == null || input == null) throw new IllegalArgumentException("invalid submission");
        submitters.lockSubmitter(account);
        Row row = prepare(account, UUID.randomUUID(), input, true, 0);
        Row prior = mapper.findByKey(account, key);
        if (prior != null) {
            if (!privateDraft(prior).equals(privateDraft(row)) || "WITHDRAWN".equals(prior.status())) {
                throw new ContentException(Error.IDEMPOTENCY_CONFLICT);
            }
            return new Result(view(prior), false);
        }
        int revision = checkRevision(account, key, input.draftRevision());
        checkAttachments(row);
        if (filter.blocks(row.title()) || filter.blocks(row.body())
                || (row.originalAuthor() != null && filter.blocks(row.originalAuthor()))) {
            throw new ContentException(Error.SUBMISSION_BLOCKED);
        }
        if (mapper.count(account, PENDING.name()) >= ContentVideoSubmissionService.MAX_PENDING) {
            throw new ContentException(Error.SUBMISSION_TOO_MANY);
        }
        mapper.insert(row, key);
        if (revision > 0) deleteDraft(account, key, revision);
        return new Result(view(row), true);
    }

    private Row prepare(UUID account, UUID id, Draft d, boolean submitting, int revision) {
        String city = text(d.cityCode(), 16, submitting);
        if (city != null) requireCity(city);
        String title = text(d.title(), MAX_TITLE, submitting);
        String body = text(d.body() == null ? null : d.body().replace("\r\n", "\n"), MAX_BODY, submitting);
        String cover = !submitting && (d.coverUrl() == null || d.coverUrl().isBlank()) ? null : image(d.coverUrl());
        List<String> images = d.imageUrls() == null ? List.of() : d.imageUrls();
        if (images.size() > MAX_IMAGES) throw new IllegalArgumentException("too many images");
        String urls = String.join("\n", images.stream().map(this::image).toList());
        String category = text(d.category(), 16, submitting);
        if (category != null) NewsCategory.valueOf(category);
        if (submitting && (!Boolean.TRUE.equals(d.rightsConfirmed()) || d.aiGenerated() == null)) {
            throw new IllegalArgumentException("declaration required");
        }
        String author = text(d.originalAuthor(), 40, false);
        String url = text(d.sourceUrl(), 420, false);
        if ("LICENSED".equals(d.source())) {
            if (submitting && (author == null || url == null || d.proofId() == null)) {
                throw new IllegalArgumentException("attribution and authorization required");
            }
            if (author != null && author.contains("\n")) throw new IllegalArgumentException("invalid author");
            if (submitting && url != null) {
                OpsText.httpsUrl(url, "sourceUrl");
                // 原文地址作为可见文本保存。不能公开临时签名、用户凭据或受保护的站内媒体地址。
                if (url.matches("(?i).*(?:[?&](?:token|access_token|auth|signature|x-amz-signature|key|ticket)=|/api/v1/).*")) {
                    throw new IllegalArgumentException("public article link required");
                }
            }
        } else if (!"ORIGINAL".equals(d.source()) || author != null || url != null || d.proofId() != null) {
            throw new IllegalArgumentException("invalid source");
        }
        return new Row(id, account, city, title, cover, body, urls, submitting ? PENDING.name() : "DRAFT",
                null, null, now(), null, revision, category, d.source(), author, url,
                d.proofId(), d.aiGenerated(), d.revisionOf());
    }

    private void checkAttachments(Row row) {
        if (row.proofId() != null && !row.proofId().equals(mapper.ownedProof(row.proofId(), row.accountId()))) {
            throw new IllegalArgumentException("authorization file unavailable");
        }
        if (row.revisionOf() != null && mapper.rejected(row.accountId(), row.revisionOf()) == null) {
            throw new ContentNotFoundException();
        }
    }

    private void requireCity(String city) {
        if (!"ALL".equals(city) && cities.cityName(ContentReadService.requireCity(city)).isEmpty()) {
            throw new IllegalArgumentException("invalid city");
        }
    }

    @Transactional(readOnly = true)
    public List<Saved> drafts(ContentActor actor) {
        return mapper.drafts(requireAccount(actor)).stream().map(KnowledgeSubmissionService::saved).toList();
    }

    @Transactional(readOnly = true)
    public Draft rejected(ContentActor actor, UUID id) {
        Row row = mapper.rejected(requireAccount(actor), id);
        if (row == null) throw new ContentNotFoundException();
        return new Draft(row.cityCode(), row.title(), row.coverUrl(), row.body(), images(row), row.category(),
                row.source() == null ? "ORIGINAL" : row.source(), row.originalAuthor(), row.sourceUrl(), row.proofId(),
                row.aiGenerated(), false, 0, id);
    }

    @Transactional
    public Saved saveDraft(ContentActor actor, UUID id, Draft input) {
        UUID account = requireAccount(actor);
        if (id == null || input == null) throw new IllegalArgumentException("invalid draft");
        submitters.lockSubmitter(account);
        if (mapper.findByKey(account, id) != null) throw new ContentException(Error.IDEMPOTENCY_CONFLICT);
        int revision = checkRevision(account, id, input.draftRevision());
        if (revision == 0 && mapper.draftCount(account) >= 10) throw new OpsException(KnowledgeReviewError.DRAFT_LIMIT);
        Row row = prepare(account, id, input, false, revision + 1);
        checkAttachments(row);
        if (mapper.saveDraft(row) != 1) throw new OpsException(KnowledgeReviewError.DRAFT_CONFLICT);
        return saved(row);
    }

    private int checkRevision(UUID account, UUID id, Integer expected) {
        Row previous = mapper.draft(account, id);
        int revision = previous == null ? 0 : previous.revision();
        if (revision != (expected == null ? 0 : expected)) throw new OpsException(KnowledgeReviewError.DRAFT_CONFLICT);
        return revision;
    }

    @Transactional
    public void discard(ContentActor actor, UUID id, int revision) {
        UUID account = requireAccount(actor);
        submitters.lockSubmitter(account);
        deleteDraft(account, id, revision);
    }

    private void deleteDraft(UUID account, UUID id, int revision) {
        if (mapper.deleteDraft(account, id, revision) != 1) throw new OpsException(KnowledgeReviewError.DRAFT_CONFLICT);
    }

    private static Saved saved(Row row) {
        return new Saved(row.id(), row.revision(), row.createdAt(), privateDraft(row));
    }

    private static Draft privateDraft(Row row) {
        return new Draft(row.cityCode(), row.title(), row.coverUrl(), row.body(), images(row), row.category(),
                row.source(), row.originalAuthor(), row.sourceUrl(), row.proofId(), row.aiGenerated(),
                false, row.revision(), row.revisionOf());
    }

    @Transactional
    public UUID uploadProof(ContentActor actor, byte[] jpeg) {
        UUID owner = requireAccount(actor);
        if (jpeg == null || jpeg.length < 1 || jpeg.length > 2 * 1024 * 1024) {
            throw new IllegalArgumentException("invalid proof");
        }
        submitters.lockSubmitter(owner);
        OffsetDateTime at = now();
        if (mapper.uploadsSince(owner, at.minusDays(1)) >= 12) throw new OpsException(KnowledgeReviewError.PROOF_LIMIT);
        UUID id = UUID.randomUUID();
        mapper.addProof(id, owner, jpeg, at);
        return id;
    }

    @Scheduled(fixedDelay = 3600000, initialDelay = 60000)
    @Transactional
    public void expireUnboundProofs() {
        mapper.clearUnboundProofs(now().minusDays(1));
    }

    @Transactional(readOnly = true)
    public byte[] reviewProof(UUID submissionId) {
        var image = mapper.reviewProof(submissionId);
        if (image == null) throw new ContentNotFoundException();
        return image.jpeg();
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
        return page(requireAccount(actor), null, new ReviewFilter(null, null, null, null), page, size);
    }

    public long pendingForReview() {
        return mapper.count(null, PENDING.name());
    }

    @Transactional(readOnly = true)
    public Page reviewList(String status, UUID articleId, String keyword, String category, String source,
                           int page, int size) {
        String categoryCode = text(category, 16, false);
        if (categoryCode != null) NewsCategory.valueOf(categoryCode);
        String sourceCode = text(source, 12, false);
        if (sourceCode != null && !"ORIGINAL".equals(sourceCode) && !"LICENSED".equals(sourceCode)) {
            throw new IllegalArgumentException("invalid source");
        }
        var filter = new ReviewFilter(articleId, text(keyword, 120, false), categoryCode, sourceCode);
        String code = status == null || status.isBlank() ? null
                : ContentReadService.parse(ContentVideoSubmissionStatus.class, status).name();
        return page(null, code, filter, page, size);
    }

    private Page page(UUID account, String status, ReviewFilter filter, int page, int size) {
        requirePage(page, size);
        long total = mapper.filteredCount(account, status, filter);
        List<View> rows = mapper.page(account, status, filter, size, (long) (page - 1) * size)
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
    public View approve(UUID id, UUID operator, boolean checked) {
        Row row = lockFor(id, PENDING);
        requireCity(row.cityCode());
        UUID article = UUID.randomUUID();
        OffsetDateTime at = now();
        if (row.source() != null && !checked) throw new IllegalArgumentException("manual verification required");
        if ("LICENSED".equals(row.source()) && (row.proofId() == null ||
                !row.proofId().equals(mapper.ownedProof(row.proofId(), row.accountId())))) {
            throw new IllegalArgumentException("authorization required");
        }
        String source = row.source() == null ? null : ("LICENSED".equals(row.source())
                ? "授权转载 · " + row.originalAuthor() : "用户原创") + (Boolean.TRUE.equals(row.aiGenerated()) ? " · 含 AI 生成内容" : "");
        mapper.publish(row, article, author(row), at, source);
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
        if ("LICENSED".equals(row.source())) {
            articles.insertBlock(UUID.randomUUID(), article, order, ContentBlockType.NOTICE.name(),
                    "原作者 " + row.originalAuthor() + "\n原文 " + row.sourceUrl(), null, null, null);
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
    public View remove(UUID id, String reason, UUID operator) {
        String why = text(reason, ContentVideoSubmissionService.MAX_REASON, true);
        Row row = lockFor(id, APPROVED);
        OffsetDateTime at = now();
        mapper.offline(row.articleId(), at);
        mapper.remove(id, why, operator, at);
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
                row.createdAt(), row.reviewedAt(), author(row), row.category(), row.source(), row.originalAuthor(),
                row.sourceUrl(), row.proofId() != null, row.aiGenerated(), row.revisionOf());
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }
}
