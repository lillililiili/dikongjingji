package com.lowaltitude.inspection.opsimport.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.activity.application.ops.ActivityImport;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsService;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews;
import com.lowaltitude.inspection.ops.OpsTestSupport;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** 批量导入 ACTIVITIES 类的写入器：导入记录逐列映射成活动模块的记录，结果映射回 ACTIVITY 类的写入结果。 */
class ActivityImportWriterTest {

    private static final UUID ACTIVITY = UUID.fromString("a2000000-0000-4000-8000-000000000101");
    private static final UUID OTHER = UUID.fromString("a2000000-0000-4000-8000-000000000102");
    private static final UUID ORGANIZER = UUID.fromString("a1000000-0000-4000-8000-000000000001");
    private static final UUID CO_ORGANIZER = UUID.fromString("a1000000-0000-4000-8000-000000000002");
    private static final OffsetDateTime STARTS = OffsetDateTime.parse("2026-12-06T09:00+08:00");
    private static final OpsImportPorts.Actor ACTOR = new OpsImportPorts.Actor(OpsTestSupport.OPERATOR_ID,
            OpsTestSupport.OPERATOR_NAME);

    private final ActivityOpsService service = mock(ActivityOpsService.class);
    private final ActivityImportWriter writer = new ActivityImportWriter(service);

    @Test
    void mapsEveryColumnAndTheSessionsThenReportsEachActivity() {
        when(service.importActivities(any(), eq("批次 e8000000"), any())).thenReturn(List.of(
                new ActivityImport.Written("ACT-1", ACTIVITY, true), new ActivityImport.Written("ACT-2", OTHER, false)));

        List<OpsImportPorts.Written> written = writer.write(new ActivityImportRecords.Batch(List.of(
                new ActivityImportRecords.Activity(ACTIVITY, "ACT-1", ORGANIZER, CO_ORGANIZER, "CONTEST",
                        "青少年无人机编程挑战赛", "图形化编程", "https://cdn.example.com/cover.jpg", "370500", "东营体验馆",
                        "东营市东城示例路 1 号", 118.5823, 37.4487, "周六周日两场", "PER_PERSON", 12000L, 8, 14, "8–14 岁",
                        "每场 30 人", "开始前 48 小时可退", "PUBLISHED",
                        List.of(new ActivityImportRecords.Session("上午场", STARTS, STARTS.plusHours(3),
                                STARTS.minusHours(1), STARTS.minusDays(1), 30, "ACTIVE"))),
                new ActivityImportRecords.Activity(OTHER, "ACT-2", ORGANIZER, null, "OPEN_DAY", "开放日", null, null,
                        "370500", "馆", "址", null, null, null, "FREE", null, null, null, null, null, null, "DRAFT",
                        List.of()))), "批次 e8000000", ACTOR);

        assertThat(written).containsExactly(
                new OpsImportPorts.Written(OpsImportRefKind.ACTIVITY, "ACT-1", ACTIVITY, true),
                new OpsImportPorts.Written(OpsImportRefKind.ACTIVITY, "ACT-2", OTHER, false));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ActivityImport.Activity>> records = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<ActivityOpsViews.Operator> operator = ArgumentCaptor.forClass(ActivityOpsViews.Operator.class);
        verify(service).importActivities(records.capture(), eq("批次 e8000000"), operator.capture());
        assertThat(operator.getValue()).isEqualTo(new ActivityOpsViews.Operator(OpsTestSupport.OPERATOR_ID,
                OpsTestSupport.OPERATOR_NAME));
        assertThat(records.getValue()).containsExactly(
                new ActivityImport.Activity(ACTIVITY, "ACT-1", ORGANIZER, CO_ORGANIZER, "CONTEST", "青少年无人机编程挑战赛",
                        "图形化编程", "https://cdn.example.com/cover.jpg", "370500", "东营体验馆", "东营市东城示例路 1 号",
                        118.5823, 37.4487, "周六周日两场", "PER_PERSON", 12000L, 8, 14, "8–14 岁", "每场 30 人",
                        "开始前 48 小时可退", "PUBLISHED",
                        List.of(new ActivityImport.Session("上午场", STARTS, STARTS.plusHours(3), STARTS.minusHours(1),
                                STARTS.minusDays(1), 30, "ACTIVE"))),
                new ActivityImport.Activity(OTHER, "ACT-2", ORGANIZER, null, "OPEN_DAY", "开放日", null, null, "370500",
                        "馆", "址", null, null, null, "FREE", null, null, null, null, null, null, "DRAFT", List.of()));
    }
}
