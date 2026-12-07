package com.lowaltitude.inspection.experience.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.lowaltitude.inspection.experience.application.ExperienceRecordException.Error;
import com.lowaltitude.inspection.experience.application.ExperienceRecordRows.RecordRow;
import com.lowaltitude.inspection.experience.application.ExperienceRecordRows.RecordableItemRow;
import com.lowaltitude.inspection.experience.application.ExperienceRecordService.RecordResult;
import com.lowaltitude.inspection.experience.infrastructure.persistence.ExperienceRecordMapper;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionOperations;

/**
 * 线上体验记录的规则（S5-4；2026-12-06 起只有软件试用和课程试听）。mapper 换成内存实现（按 SQL 的条件和
 * V004、V015 的约束写），时钟固定；换时间时用同一份数据另起一个服务。SQL 文本由 ExperienceRecordMapperContractTest 检查。
 */
class ExperienceRecordServiceTest {

    /** 北京时间 2026-11-22 10:00。 */
    private static final Instant NOW = Instant.parse("2026-11-22T02:00:00Z");
    private static final UUID ACCOUNT = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID OTHER_ACCOUNT = UUID.fromString("11111111-1111-1111-1111-222222222222");
    private static final UUID DEMO = UUID.fromString("b1000000-0000-4000-8000-000000000003");
    private static final UUID SOFTWARE = UUID.fromString("b1000000-0000-4000-8000-000000000004");
    private static final UUID COURSE = UUID.fromString("b1000000-0000-4000-8000-000000000005");
    private static final UUID DRAFT = UUID.fromString("b1000000-0000-4000-8000-000000000007");
    private static final UUID NO_MINUTES = UUID.fromString("b1000000-0000-4000-8000-000000000008");

    private final InMemoryRecords mapper = new InMemoryRecords();
    private final ExperienceRecordService service = serviceAt(NOW);

    ExperienceRecordServiceTest() {
        mapper.items.put(DEMO, new RecordableItemRow(DEMO, "RECORDED_DEMO", "3 分钟看懂编程机器人", "PUBLISHED", null));
        mapper.items.put(SOFTWARE, new RecordableItemRow(SOFTWARE, "SOFTWARE_TRIAL", "图形化编程软件试用", "PUBLISHED", 25));
        mapper.items.put(COURSE, new RecordableItemRow(COURSE, "COURSE_TRIAL", "无人机飞行原理（试听）", "PUBLISHED", 10080));
        mapper.items.put(DRAFT, new RecordableItemRow(DRAFT, "SOFTWARE_TRIAL", "未发布的示例试用", "DRAFT", 25));
        mapper.items.put(NO_MINUTES, new RecordableItemRow(NO_MINUTES, "SOFTWARE_TRIAL", "没配时长", "PUBLISHED", null));
    }

    @Test
    void aTrialStartsOnceRunsForItsMinutesAndCanBeEndedEarly() {
        RecordResult started = service.startTrial(ACCOUNT, SOFTWARE);
        RecordResult again = serviceAt(NOW.plusSeconds(60)).startTrial(ACCOUNT, SOFTWARE);

        assertThat(started.created()).isTrue();
        assertThat(again.created()).isFalse();
        assertThat(again.record().recordId()).isEqualTo(started.record().recordId());
        assertThat(started.record().status()).isEqualTo(ExperienceRecordStatus.ACTIVE);
        assertThat(started.record().expiresAt()).isEqualTo(started.record().startedAt().plusMinutes(25));
        assertThat(started.record().experience().type()).isEqualTo(ExperienceType.SOFTWARE_TRIAL);
        assertThat(mapper.locks).containsExactly(
                "experience-trial:" + ACCOUNT + ":" + SOFTWARE,
                "experience-trial:" + ACCOUNT + ":" + SOFTWARE);

        ExperienceRecordView ended = serviceAt(NOW.plusSeconds(7 * 60)).endTrial(ACCOUNT, started.record().recordId());
        assertThat(ended.status()).isEqualTo(ExperienceRecordStatus.ENDED);
        assertThat(ended.endedAt()).isEqualTo(OffsetDateTime.ofInstant(NOW.plusSeconds(7 * 60), ZoneOffset.UTC));
        // 重复结束不出错，时间不变。
        assertThat(serviceAt(NOW.plusSeconds(9 * 60)).endTrial(ACCOUNT, started.record().recordId()).endedAt())
                .isEqualTo(ended.endedAt());
        // 结束以后再开始是新的一条。
        assertThat(serviceAt(NOW.plusSeconds(10 * 60)).startTrial(ACCOUNT, SOFTWARE).created()).isTrue();
    }

    @Test
    void aCoursePreviewRunsForItsOwnMinutes() {
        RecordResult started = service.startTrial(ACCOUNT, COURSE);

        assertThat(started.record().experience().type()).isEqualTo(ExperienceType.COURSE_TRIAL);
        assertThat(started.record().expiresAt()).isEqualTo(started.record().startedAt().plusMinutes(10080));
    }

    @Test
    void aTrialPastItsMinutesReadsExpiredAndStaysUnended() {
        RecordResult started = service.startTrial(ACCOUNT, SOFTWARE);
        ExperienceRecordService later = serviceAt(NOW.plusSeconds(26 * 60));

        assertThat(later.readRecord(ACCOUNT, started.record().recordId()).status())
                .isEqualTo(ExperienceRecordStatus.EXPIRED);
        ExperienceRecordView ended = later.endTrial(ACCOUNT, started.record().recordId());
        assertThat(ended.status()).isEqualTo(ExperienceRecordStatus.EXPIRED);
        assertThat(ended.endedAt()).isNull();
        assertThat(later.startTrial(ACCOUNT, SOFTWARE).created()).isTrue();
    }

    @Test
    void onlyPublishedTrialItemsWithMinutesStart() {
        assertError(Error.NOT_RECORDABLE, () -> service.startTrial(ACCOUNT, DEMO));
        assertError(Error.NOT_RECORDABLE, () -> service.startTrial(ACCOUNT, DRAFT));
        assertError(Error.NOT_RECORDABLE, () -> service.startTrial(ACCOUNT, NO_MINUTES));
        assertError(Error.NOT_FOUND, () -> service.startTrial(ACCOUNT, UUID.randomUUID()));
        assertThatThrownBy(() -> service.startTrial(ACCOUNT, null)).isInstanceOf(IllegalArgumentException.class);
        assertThat(mapper.records).isEmpty();
    }

    /** 库里只剩 kind = 'TRIAL'（V015）；万一读到别的 kind，“结束”也不该当作试用处理。 */
    @Test
    void aRecordThatIsNotATrialCannotBeEnded() {
        UUID legacy = mapper.storeLegacy(ACCOUNT, SOFTWARE, OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC).minusDays(1));

        assertError(Error.NOT_TRIAL, () -> service.endTrial(ACCOUNT, legacy));
    }

    @Test
    void anotherAccountsRecordIsNotFoundAndListsAreTheAccountsOwnNewestFirst() {
        UUID older = serviceAt(NOW.minusSeconds(24 * 3600)).startTrial(ACCOUNT, COURSE).record().recordId();
        UUID trial = service.startTrial(ACCOUNT, SOFTWARE).record().recordId();
        service.startTrial(OTHER_ACCOUNT, SOFTWARE);

        assertError(Error.NOT_FOUND, () -> service.readRecord(OTHER_ACCOUNT, older));
        assertError(Error.NOT_FOUND, () -> service.endTrial(OTHER_ACCOUNT, trial));

        ExperienceRecordPageView page = service.listRecords(ACCOUNT, null, 1, 1);
        assertThat(page.total()).isEqualTo(2);
        assertThat(page.hasMore()).isTrue();
        assertThat(page.items()).extracting(ExperienceRecordView::recordId).containsExactly(trial);
        assertThat(service.listRecords(ACCOUNT, null, 2, 1).items())
                .extracting(ExperienceRecordView::recordId).containsExactly(older);
        assertThat(service.listRecords(ACCOUNT, COURSE, 1, 20).items())
                .extracting(ExperienceRecordView::recordId).containsExactly(older);
        assertThatThrownBy(() -> service.listRecords(ACCOUNT, null, 0, 20)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.listRecords(ACCOUNT, null, 1, 51)).isInstanceOf(IllegalArgumentException.class);
    }

    // ---- 工具 ----

    private ExperienceRecordService serviceAt(Instant instant) {
        return new ExperienceRecordService(
                mapper, TransactionOperations.withoutTransaction(), Clock.fixed(instant, ZoneOffset.UTC));
    }

    private static void assertError(Error error, ThrowingCallable call) {
        assertThatThrownBy(call)
                .isInstanceOfSatisfying(ExperienceRecordException.class,
                        exception -> assertThat(exception.error()).isEqualTo(error));
    }

    /** 按 ExperienceRecordMapper 的 SQL 条件写的内存实现。 */
    private static final class InMemoryRecords implements ExperienceRecordMapper {
        final Map<UUID, RecordableItemRow> items = new HashMap<>();
        final List<Stored> records = new ArrayList<>();
        final List<String> locks = new ArrayList<>();

        private static final class Stored {
            UUID id;
            UUID accountId;
            UUID experienceId;
            String kind;
            OffsetDateTime startedAt;
            OffsetDateTime endedAt;
            OffsetDateTime expiresAt;
        }

        private RecordRow row(Stored stored) {
            RecordableItemRow item = items.get(stored.experienceId);
            return new RecordRow(stored.id, item.experienceId(), item.type(), item.title(), null, null,
                    stored.kind, stored.startedAt, stored.endedAt, stored.expiresAt);
        }

        /** 直接塞一条不是试用的旧记录（现在的 SQL 插不出来）。 */
        UUID storeLegacy(UUID accountId, UUID experienceId, OffsetDateTime startedAt) {
            Stored stored = new Stored();
            stored.id = UUID.randomUUID();
            stored.accountId = accountId;
            stored.experienceId = experienceId;
            stored.kind = "LEGACY";
            stored.startedAt = startedAt;
            stored.endedAt = startedAt.plusMinutes(3);
            records.add(stored);
            return stored.id;
        }

        @Override
        public RecordableItemRow findItem(UUID experienceId) {
            return items.get(experienceId);
        }

        @Override
        public Integer lockTrialStart(String lockKey) {
            locks.add(lockKey);
            return 1;
        }

        @Override
        public RecordRow findActiveTrial(UUID accountId, UUID experienceId, OffsetDateTime now) {
            return records.stream()
                    .filter(r -> r.accountId.equals(accountId) && r.experienceId.equals(experienceId))
                    .filter(r -> "TRIAL".equals(r.kind) && r.endedAt == null && r.expiresAt.isAfter(now))
                    .max(Comparator.comparing(r -> r.startedAt))
                    .map(this::row).orElse(null);
        }

        @Override
        public int insertTrial(UUID id, UUID accountId, UUID experienceId, OffsetDateTime at, OffsetDateTime expiresAt) {
            // V004、V015 的约束
            assertThat(expiresAt).isAfter(at);
            Stored stored = new Stored();
            stored.id = id;
            stored.accountId = accountId;
            stored.experienceId = experienceId;
            stored.kind = "TRIAL";
            stored.startedAt = at;
            stored.expiresAt = expiresAt;
            records.add(stored);
            return 1;
        }

        @Override
        public RecordRow findRecord(UUID accountId, UUID recordId) {
            return records.stream()
                    .filter(r -> r.accountId.equals(accountId) && r.id.equals(recordId))
                    .findFirst().map(this::row).orElse(null);
        }

        @Override
        public RecordRow lockRecord(UUID accountId, UUID recordId) {
            return findRecord(accountId, recordId);
        }

        @Override
        public int endTrial(UUID accountId, UUID recordId, OffsetDateTime at) {
            for (Stored r : records) {
                if (r.accountId.equals(accountId) && r.id.equals(recordId) && "TRIAL".equals(r.kind)
                        && r.endedAt == null && r.expiresAt.isAfter(at)) {
                    r.endedAt = at;
                    return 1;
                }
            }
            return 0;
        }

        private List<Stored> mine(UUID accountId, String experienceId) {
            return records.stream()
                    .filter(r -> r.accountId.equals(accountId))
                    .filter(r -> "ALL".equals(experienceId) || Objects.equals(r.experienceId.toString(), experienceId))
                    .sorted(Comparator.comparing((Stored r) -> r.startedAt).reversed())
                    .toList();
        }

        @Override
        public long countRecords(UUID accountId, String experienceId) {
            return mine(accountId, experienceId).size();
        }

        @Override
        public List<RecordRow> findRecords(UUID accountId, String experienceId, int limit, int offset) {
            return mine(accountId, experienceId).stream().skip(offset).limit(limit).map(this::row).toList();
        }
    }
}
