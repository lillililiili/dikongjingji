package com.lowaltitude.inspection.experience.application.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.experience.infrastructure.persistence.VenueOpsMapper;
import com.lowaltitude.inspection.experience.infrastructure.persistence.VenueOpsMapper.ImportSessionRow;
import com.lowaltitude.inspection.experience.infrastructure.persistence.VenueOpsMapper.VenueRow;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** 批量导入 VENUES 类写进体验模块：按 ID 新建或更新、没带的表不动、须知与设备整份替换、场次按开始时间对齐。 */
class VenueOpsServiceImportTest {

    /** 2026-11-23（周一）09:00 北京时间。 */
    private static final Instant NOW = Instant.parse("2026-11-23T01:00:00Z");
    private static final OffsetDateTime AT = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final UUID VENUE = UUID.fromString("b2000000-0000-4000-8000-000000000001");
    private static final UUID PROJECT = UUID.fromString("b4000000-0000-4000-8000-000000000101");
    private static final UUID OPERATOR_ORG = UUID.fromString("a1000000-0000-4000-8000-000000000004");
    private static final UUID PRODUCT = UUID.fromString("c2000000-0000-4000-8000-000000000101");
    private static final VenueOpsService.Operator OPERATOR =
            new VenueOpsService.Operator(UUID.fromString("90000000-0000-4000-8000-0000000000b1"), "平台运营（示例）");

    private final VenueOpsMapper mapper = mock(VenueOpsMapper.class);
    private final VenueOpsService service = new VenueOpsService(mapper,
            code -> "370500".equals(code) ? Optional.of("东营市") : Optional.empty(),
            org -> Optional.of("东营低空与机器人体验馆"),
            VenueOpsPorts.Products.unchecked(), (type, ids) -> java.util.Set.of(),
            Clock.fixed(NOW, ZoneOffset.UTC));

    @BeforeEach
    void changesAreRecorded() {
        when(mapper.insertChange(any(), any(), any(), any(), any(), any(), any(), any())).thenReturn(1);
        when(mapper.upsertVenue(any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), anyInt(),
                any(), any())).thenReturn(1);
        when(mapper.updateImportedSession(any(), any(), anyInt(), anyString(), anyInt(), any())).thenReturn(1);
    }

    @Test
    void firstImportCreatesVenueProjectsSessionsInfoItemsAndDevicesWithOneRecord() {
        when(mapper.venueExists(VENUE)).thenReturn(false);
        when(mapper.projectExists(PROJECT)).thenReturn(false);
        when(mapper.lockProjectSessions(PROJECT)).thenReturn(List.of());
        OffsetDateTime starts = AT.plusDays(1);

        List<VenueImport.Written> written = service.importVenues(List.of(venue(
                List.of(new VenueImport.InfoItem("交通", "地铁 2 号线", 20), new VenueImport.InfoItem("入口", "东门入场", 10)),
                List.of(project(List.of(new VenueImport.Session(starts, starts.plusMinutes(30), 8, "ACTIVE")))),
                List.of(new VenueImport.Device("ROBOT", "机器狗", "能跑", "https://cdn.example.com/dog.jpg",
                        "ACCOMPANIED_TRIAL", PRODUCT, 10, "ACTIVE")))), "批次 abcd1234", OPERATOR);

        assertThat(written).containsExactly(
                new VenueImport.Written(VenueImport.Kind.VENUE, "V1", VENUE, true),
                new VenueImport.Written(VenueImport.Kind.PROJECT, "P1", PROJECT, true));
        verify(mapper).upsertVenue(VENUE, OPERATOR_ORG, "东营低空与机器人体验馆", "https://cdn.example.com/v.jpg", "370500",
                "东营区示例路 66 号", 118.67, 37.43, "0546-8000 0000", "09:30–18:00", 10, "PUBLISHED", AT);
        verify(mapper, never()).lockVenue(any());
        // 须知整份替换，按给的排序重排。
        verify(mapper).deleteInfoItems(VENUE);
        verify(mapper).insertInfoItem(VENUE, "入口", "东门入场", 10, AT);
        verify(mapper).insertInfoItem(VENUE, "交通", "地铁 2 号线", 20, AT);
        verify(mapper).upsertProject(PROJECT, VENUE, "机器人避障闯关", 30, 6, 8, null, 3900L, 10, "ACTIVE", AT);
        verify(mapper).insertImportedSession(PROJECT, starts, starts.plusMinutes(30), 8, "ACTIVE", AT);
        verify(mapper).deleteDevices(VENUE);
        verify(mapper).insertImportedDevice(any(), eq(VENUE), eq("ROBOT"), eq("机器狗"), eq("能跑"),
                eq("https://cdn.example.com/dog.jpg"), eq("ACCOMPANIED_TRIAL"), eq(PRODUCT), eq(10), eq("ACTIVE"), eq(AT));
        ArgumentCaptor<String> summary = ArgumentCaptor.forClass(String.class);
        verify(mapper).insertChange(eq(VENUE), eq("VENUE"), eq(VENUE), eq("IMPORT"), summary.capture(),
                eq(OPERATOR.accountId()), eq("平台运营（示例）"), eq(AT));
        assertThat(summary.getValue()).startsWith("批量导入（批次 abcd1234）新建场馆“东营低空与机器人体验馆”")
                .contains("项目 1 个").contains("场次新建 1 场").contains("设备 1 台").contains("状态 PUBLISHED");
    }

    @Test
    void theSameIdAgainUpdatesAndTablesNotInTheBatchAreLeftAlone() {
        when(mapper.venueExists(VENUE)).thenReturn(true);
        when(mapper.lockVenue(VENUE)).thenReturn(venueRow());
        when(mapper.projectExists(PROJECT)).thenReturn(true);

        List<VenueImport.Written> written = service.importVenues(List.of(venue(null, List.of(project(null)), null)),
                "批次 abcd1234", OPERATOR);

        assertThat(written).extracting(VenueImport.Written::created).containsExactly(false, false);
        verify(mapper).lockVenue(VENUE);
        verify(mapper).upsertVenue(eq(VENUE), eq(OPERATOR_ORG), anyString(), anyString(), eq("370500"), anyString(),
                any(), any(), any(), any(), eq(10), eq("PUBLISHED"), eq(AT));
        verify(mapper).upsertProject(eq(PROJECT), eq(VENUE), anyString(), eq(30), eq(6), eq(8), isNull(), eq(3900L),
                eq(10), eq("ACTIVE"), eq(AT));
        verify(mapper, never()).deleteInfoItems(any());
        verify(mapper, never()).insertInfoItem(any(), any(), any(), anyInt(), any());
        verify(mapper, never()).lockProjectSessions(any());
        verify(mapper, never()).deleteDevices(any());
        verify(mapper, never()).insertImportedDevice(any(), any(), any(), any(), any(), any(), any(), any(), anyInt(),
                any(), any());
        verify(mapper).insertChange(eq(VENUE), eq("VENUE"), eq(VENUE), eq("IMPORT"),
                contains("更新场馆“东营低空与机器人体验馆”，项目 1 个，状态 PUBLISHED"), any(), any(), eq(AT));
    }

    @Test
    void sessionsAlignByStartTimeAndBookedOrStartedOnesAreNeverDeleted() {
        when(mapper.venueExists(VENUE)).thenReturn(false);
        when(mapper.projectExists(PROJECT)).thenReturn(true);
        OffsetDateTime matched = AT.plusDays(1);
        OffsetDateTime dropped = AT.plusDays(2);
        OffsetDateTime booked = AT.plusDays(3);
        OffsetDateTime started = AT.minusHours(1);
        OffsetDateTime fresh = AT.plusDays(4);
        UUID matchedId = UUID.randomUUID();
        UUID droppedId = UUID.randomUUID();
        UUID bookedId = UUID.randomUUID();
        UUID startedId = UUID.randomUUID();
        when(mapper.lockProjectSessions(PROJECT)).thenReturn(List.of(
                new ImportSessionRow(startedId, started, 8, 3, "ACTIVE", 0, true),
                // 同一开始时间但别的时区写法也算对上。
                new ImportSessionRow(matchedId, matched.withOffsetSameInstant(ZoneOffset.ofHours(8)), 8, 0, "STOPPED", 2,
                        false),
                new ImportSessionRow(droppedId, dropped, 8, 0, "ACTIVE", 0, false),
                new ImportSessionRow(bookedId, booked, 8, 0, "ACTIVE", 1, true)));

        service.importVenues(List.of(venue(null, List.of(project(List.of(
                new VenueImport.Session(matched, matched.plusMinutes(45), 10, "ACTIVE"),
                new VenueImport.Session(fresh, fresh.plusMinutes(30), 6, "CANCELLED")))), null)), "批次 abcd1234",
                OPERATOR);

        verify(mapper).updateImportedSession(matchedId, matched.plusMinutes(45), 10, "ACTIVE", 2, AT);
        verify(mapper).deleteSession(droppedId);
        verify(mapper, never()).deleteSession(bookedId);
        verify(mapper, never()).deleteSession(startedId);
        verify(mapper, never()).updateImportedSession(eq(bookedId), any(), anyInt(), anyString(), anyInt(), any());
        verify(mapper, never()).updateImportedSession(eq(startedId), any(), anyInt(), anyString(), anyInt(), any());
        verify(mapper).insertImportedSession(PROJECT, fresh, fresh.plusMinutes(30), 6, "CANCELLED", AT);
        verify(mapper).insertChange(eq(VENUE), eq("VENUE"), eq(VENUE), eq("IMPORT"),
                contains("场次新建 1 场、更新 1 场、删除 1 场、保留有预约或已开始的 2 场"), any(), any(), eq(AT));
    }

    @Test
    void aMatchedSessionWithBookingsCannotBeCancelledOrShrunkBelowItsBookings() {
        when(mapper.venueExists(VENUE)).thenReturn(true);
        when(mapper.lockVenue(VENUE)).thenReturn(venueRow());
        when(mapper.projectExists(PROJECT)).thenReturn(true);
        OffsetDateTime starts = AT.plusDays(1);
        UUID sessionId = UUID.randomUUID();
        when(mapper.lockProjectSessions(PROJECT)).thenReturn(List.of(
                new ImportSessionRow(sessionId, starts, 8, 5, "ACTIVE", 1, true)));

        Throwable cancelled = catchThrowable(() -> service.importVenues(List.of(venue(null, List.of(project(List.of(
                new VenueImport.Session(starts, starts.plusMinutes(30), 8, "CANCELLED")))), null)), "批次 abcd1234",
                OPERATOR));
        assertThat(cancelled).isInstanceOf(OpsException.class);
        assertThat(((OpsException) cancelled).error()).isEqualTo(VenueOpsError.SESSION_HAS_BOOKINGS);

        Throwable shrunk = catchThrowable(() -> service.importVenues(List.of(venue(null, List.of(project(List.of(
                new VenueImport.Session(starts, starts.plusMinutes(30), 4, "ACTIVE")))), null)), "批次 abcd1234",
                OPERATOR));
        assertThat(shrunk).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("booked");

        verify(mapper, never()).updateImportedSession(any(), any(), anyInt(), anyString(), anyInt(), any());
        verify(mapper, never()).deleteSession(any());
        verify(mapper, never()).insertChange(any(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void legacyDraftImportCreatesAnOfflineVenue() {
        var legacy = new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, "体验馆", null, "370500", "北一路", null,
                null, null, null, 0, "DRAFT", null, List.of(), null);
        service.importVenues(List.of(legacy), "历史模板", OPERATOR);
        verify(mapper).upsertVenue(VENUE, OPERATOR_ORG, "体验馆", null, "370500", "北一路", null, null, null,
                null, 0, "OFFLINE", AT);
    }

    @Test
    void inputsAreCheckedAgainstTheTableConstraints() {
        when(mapper.venueExists(VENUE)).thenReturn(false);
        for (VenueImport.Venue bad : List.of(
                new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, "馆", null, "370500", "地址", 118.5, null,
                        null, null, 0, "OFFLINE", null, List.of(), null),
                new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, "馆", null, "370500", "地址", 118.5, 91.0,
                        null, null, 0, "OFFLINE", null, List.of(), null),
                new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, "馆", null, "370500", "地址", null, null, null, null, 0,
                        "LIVE", null, List.of(), null),
                new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, "馆", "http://cdn.example.com/a.jpg", "370500", "地址",
                        null, null, null, null, 0, "DRAFT", null, List.of(), null),
                new VenueImport.Venue(VENUE, "V1", null, "馆", null, "370500", "地址", null, null, null, null, 0, "DRAFT",
                        null, List.of(), null),
                new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, "馆", null, "37", "地址", null, null, null, null, 0,
                        "DRAFT", null, List.of(), null))) {
            assertThat(catchThrowable(() -> service.importVenues(List.of(bad), "批次", OPERATOR))).as(bad.toString())
                    .isInstanceOf(IllegalArgumentException.class);
        }
        verify(mapper, never()).upsertVenue(any(), any(), any(), any(), any(), any(), any(), any(), any(), any(),
                anyInt(), any(), any());
    }

    private static VenueImport.Venue venue(List<VenueImport.InfoItem> infoItems, List<VenueImport.Project> projects,
                                           List<VenueImport.Device> devices) {
        return new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, " 东营低空与机器人体验馆 ", "https://cdn.example.com/v.jpg",
                "370500", "东营区示例路 66 号", 118.67, 37.43, "0546-8000 0000", "09:30–18:00", 10, "PUBLISHED", infoItems,
                projects, devices);
    }

    private static VenueImport.Project project(List<VenueImport.Session> sessions) {
        return new VenueImport.Project(PROJECT, "P1", "机器人避障闯关", 30, 6, 8, null, 3900, 10, "ACTIVE", sessions);
    }

    private static VenueRow venueRow() {
        return new VenueRow(VENUE, "东营低空与机器人体验馆", OPERATOR_ORG, "东营低空与机器人体验馆", "370500", null,
                "东营区示例路 66 号", null, null, null, null, null, 30, null, 0, "PUBLISHED", null, AT, 3, null, null, null, null, null);
    }
}
