package com.lowaltitude.inspection.experience.application;

import java.net.URI;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.media.DevelopmentMediaPath;

import com.lowaltitude.inspection.experience.application.ExperienceRecordException.Error;
import com.lowaltitude.inspection.experience.application.ExperienceRecordRows.RecordRow;
import com.lowaltitude.inspection.experience.application.ExperienceRecordRows.RecordableItemRow;
import com.lowaltitude.inspection.experience.infrastructure.persistence.ExperienceRecordMapper;
import org.springframework.transaction.support.TransactionOperations;

/**
 * 线上体验记录（S5-4，契约 contracts/openapi-experience.yaml 1.6.0）。只记登录账号自己的。
 *
 * 试用、试听：开始即记，到期时间 = 开始 + 项目的试用时长；还在试用中的再点开始返回同一条。
 * 可以提前结束；到期按时间算，不落库。（2026-12-06 起没有仿真成绩。）
 */
public final class ExperienceRecordService {

    private static final int MAX_PAGE_SIZE = 50;

    private final ExperienceRecordMapper mapper;
    private final TransactionOperations transactions;
    private final Clock clock;

    public ExperienceRecordService(ExperienceRecordMapper mapper, TransactionOperations transactions, Clock clock) {
        this.mapper = mapper;
        this.transactions = transactions;
        this.clock = clock;
    }

    public RecordResult startTrial(UUID accountId, UUID experienceId) {
        if (experienceId == null) {
            throw new IllegalArgumentException("experienceId is required");
        }
        return transactions.execute(status -> {
            RecordableItemRow item = requireItem(experienceId);
            ExperienceType type = ExperienceType.valueOf(item.type());
            if (type != ExperienceType.SOFTWARE_TRIAL && type != ExperienceType.COURSE_TRIAL
                    || item.trialMinutes() == null || item.trialMinutes() <= 0) {
                throw new ExperienceRecordException(Error.NOT_RECORDABLE);
            }
            mapper.lockTrialStart("experience-trial:" + accountId + ":" + experienceId);
            OffsetDateTime now = OffsetDateTime.now(clock);
            RecordRow active = mapper.findActiveTrial(accountId, experienceId, now);
            if (active != null) {
                return new RecordResult(toView(active, now), false);
            }
            UUID recordId = UUID.randomUUID();
            mapper.insertTrial(recordId, accountId, experienceId, now, now.plusMinutes(item.trialMinutes()));
            return new RecordResult(toView(mapper.findRecord(accountId, recordId), now), true);
        });
    }

    /** 提前结束试用。已结束、已到期的原样返回（重复点不出错）。 */
    public ExperienceRecordView endTrial(UUID accountId, UUID recordId) {
        return transactions.execute(status -> {
            RecordRow row = mapper.lockRecord(accountId, recordId);
            if (row == null) {
                throw new ExperienceRecordException(Error.NOT_FOUND);
            }
            if (!"TRIAL".equals(row.kind())) {
                throw new ExperienceRecordException(Error.NOT_TRIAL);
            }
            OffsetDateTime now = OffsetDateTime.now(clock);
            if (mapper.endTrial(accountId, recordId, now) == 0) {
                return toView(row, now);
            }
            return toView(mapper.findRecord(accountId, recordId), now);
        });
    }

    public ExperienceRecordView readRecord(UUID accountId, UUID recordId) {
        RecordRow row = mapper.findRecord(accountId, recordId);
        if (row == null) {
            throw new ExperienceRecordException(Error.NOT_FOUND);
        }
        return toView(row, OffsetDateTime.now(clock));
    }

    /** 本人的记录，最近开始的在前；experienceId 为空表示所有项目。 */
    public ExperienceRecordPageView listRecords(UUID accountId, UUID experienceId, int page, int size) {
        if (page < 1 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("page or size is invalid");
        }
        String filter = experienceId == null ? "ALL" : experienceId.toString();
        long total = mapper.countRecords(accountId, filter);
        OffsetDateTime now = OffsetDateTime.now(clock);
        List<ExperienceRecordView> items = mapper.findRecords(accountId, filter, size, (page - 1) * size).stream()
                .map(row -> toView(row, now))
                .toList();
        return new ExperienceRecordPageView(page, size, total, (long) page * size < total, items);
    }

    // ---- 规则 ----

    private RecordableItemRow requireItem(UUID experienceId) {
        RecordableItemRow item = mapper.findItem(experienceId);
        if (item == null || "DELETED".equals(item.status())) {
            throw new ExperienceRecordException(Error.NOT_FOUND);
        }
        if (!"PUBLISHED".equals(item.status())) {
            throw new ExperienceRecordException(Error.NOT_RECORDABLE);
        }
        return item;
    }

    static ExperienceRecordStatus statusOf(RecordRow row, OffsetDateTime now) {
        if (row.endedAt() != null) {
            return ExperienceRecordStatus.ENDED;
        }
        return now.isBefore(row.expiresAt()) ? ExperienceRecordStatus.ACTIVE : ExperienceRecordStatus.EXPIRED;
    }

    private static ExperienceRecordView toView(RecordRow row, OffsetDateTime now) {
        return new ExperienceRecordView(
                row.recordId(),
                new ExperienceRecordItemView(
                        row.experienceId(),
                        ExperienceType.valueOf(row.type()),
                        row.title(),
                        secureMedia(row.coverUrl(), row.title()),
                        row.productId()),
                statusOf(row, now),
                row.startedAt(),
                row.endedAt(),
                row.expiresAt());
    }

    private static ExperienceMediaView secureMedia(String url, String alt) {
        if (DevelopmentMediaPath.matches(url)) {
            return new ExperienceMediaView(url, alt);
        }
        if (url == null || url.isBlank()) {
            return null;
        }
        try {
            URI uri = URI.create(url.trim());
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null
                    ? new ExperienceMediaView(uri.toString(), alt)
                    : null;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    /** created：这一次新建了记录（201）；否则是已有的试用（200）。 */
    public record RecordResult(ExperienceRecordView record, boolean created) {
    }
}

record ExperienceRecordItemView(
        UUID experienceId,
        ExperienceType type,
        String title,
        ExperienceMediaView coverImage,
        UUID productId
) {
}

record ExperienceRecordView(
        UUID recordId,
        ExperienceRecordItemView experience,
        ExperienceRecordStatus status,
        OffsetDateTime startedAt,
        OffsetDateTime endedAt,
        OffsetDateTime expiresAt
) {
}

record ExperienceRecordPageView(
        int page,
        int size,
        long total,
        boolean hasMore,
        List<ExperienceRecordView> items
) {
}
