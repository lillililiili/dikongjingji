package com.lowaltitude.inspection.identity.application.presence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.IntervalRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.OpenSessionRow;
import com.lowaltitude.inspection.identity.infrastructure.persistence.PresenceMapper.SubjectContextRow;
import org.junit.jupiter.api.Test;

class PresenceServiceTest {

    private static final UUID USER_ID = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID ENTERPRISE_A = UUID.fromString("22222222-2222-4222-8222-222222222222");
    private static final UUID PROVIDER_ORG = UUID.fromString("33333333-3333-4333-8333-333333333333");
    private static final UUID SESSION_ID = UUID.fromString("44444444-4444-4444-8444-444444444444");

    @Test
    void platformOperatorAndSupportAreTrackedAsPlatformStaffOnAdminWeb() {
        PresenceMapper mapper = mock(PresenceMapper.class);
        Instant t0 = Instant.parse("2026-12-25T02:00:00Z");
        PresenceService service = new PresenceService(mapper, Clock.fixed(t0, ZoneOffset.UTC));
        when(mapper.findSubjectContext(USER_ID)).thenReturn(new SubjectContextRow(
                USER_ID, "运营员", "ACTIVE", PROVIDER_ORG, "PLATFORM", "ACTIVE",
                true, false, false, false, true));
        when(mapper.findOpenSessionsByInstance(USER_ID, "tab-instance-01")).thenReturn(List.of());
        when(mapper.findIntervalsOverlappingDay(any(), anyString(), any(), any(), any())).thenReturn(List.of());

        var response = service.heartbeat(
                USER_ID, null, null, "tab-instance-01", "ADMIN_WEB", 0, false, null);

        assertThat(response.tracked()).isTrue();
        verify(mapper).insertOpenSession(eq(USER_ID), eq("PLATFORM_STAFF"), eq(null),
                eq("ADMIN_WEB"), eq("tab-instance-01"), any(), any());
    }

    @Test
    void separateIdentitiesOnDifferentDevicesAccrueIndependently() {
        PresenceMapper mapper = mock(PresenceMapper.class);
        Instant t0 = Instant.parse("2026-12-25T02:00:00Z");
        PresenceService service = new PresenceService(mapper, Clock.fixed(t0, ZoneOffset.UTC));

        when(mapper.findSubjectContext(USER_ID)).thenReturn(new SubjectContextRow(
                USER_ID, "张三", "ACTIVE", null, "CUSTOMER", "ACTIVE",
                false, false, false, true, false));
        when(mapper.isActiveEnterpriseMember(USER_ID, ENTERPRISE_A)).thenReturn(true);
        when(mapper.findOpenSessionsByInstance(any(), anyString())).thenReturn(List.of());
        when(mapper.findIntervalsOverlappingDay(any(), anyString(), any(), any(), any())).thenReturn(List.of());

        // 设备 1：切换到企业 A 采购身份
        var r1 = service.heartbeat(USER_ID, null, ENTERPRISE_A, "app-device-001", "CUSTOMER_ANDROID", 0, false, null);
        // 设备 2：个人身份 H5
        var r2 = service.heartbeat(USER_ID, null, null, "h5-device-0002", "CUSTOMER_H5", 0, false, null);

        assertThat(r1.tracked()).isTrue();
        assertThat(r2.tracked()).isTrue();
        verify(mapper).insertOpenSession(eq(USER_ID), eq("CUSTOMER_ENTERPRISE"), eq(ENTERPRISE_A),
                eq("CUSTOMER_ANDROID"), eq("app-device-001"), any(), any());
        verify(mapper).insertOpenSession(eq(USER_ID), eq("CUSTOMER_PERSONAL"), eq(null),
                eq("CUSTOMER_H5"), eq("h5-device-0002"), any(), any());
    }

    @Test
    void providerStaffBrowsingCustomerAppCountsTowardsOrgStaffDuration() {
        PresenceMapper mapper = mock(PresenceMapper.class);
        Instant t0 = Instant.parse("2026-12-25T02:00:00Z");
        PresenceService service = new PresenceService(mapper, Clock.fixed(t0, ZoneOffset.UTC));

        when(mapper.findSubjectContext(USER_ID)).thenReturn(new SubjectContextRow(
                USER_ID, "商家员工李四", "ACTIVE", PROVIDER_ORG, "PROVIDER", "ACTIVE",
                true, false, true, false, false));
        when(mapper.findOpenSessionsByInstance(USER_ID, "app-staff-0001")).thenReturn(List.of());
        when(mapper.findIntervalsOverlappingDay(any(), anyString(), any(), any(), any())).thenReturn(List.of());

        var response = service.heartbeat(
                USER_ID, null, null, "app-staff-0001", "CUSTOMER_IOS", 12, false, null);

        assertThat(response.tracked()).isTrue();
        verify(mapper).insertOpenSession(eq(USER_ID), eq("ORG_STAFF"), eq(PROVIDER_ORG),
                eq("CUSTOMER_IOS"), eq("app-staff-0001"), any(), any());
    }

    @Test
    void fiveMinuteIdleTimeoutIncludesBufferAndStopsFurtherAccrual() {
        PresenceMapper mapper = mock(PresenceMapper.class);
        OffsetDateTime started = OffsetDateTime.parse("2026-12-25T02:00:00Z");
        OffsetDateTime lastSignal = OffsetDateTime.parse("2026-12-25T02:04:30Z");
        Instant idleEnd = Instant.parse("2026-12-25T02:05:00Z");
        OffsetDateTime idleEndOffset = OffsetDateTime.ofInstant(idleEnd, ZoneOffset.UTC);

        PresenceService service = new PresenceService(mapper, Clock.fixed(idleEnd, ZoneOffset.UTC));
        OpenSessionRow open = new OpenSessionRow(
                SESSION_ID, USER_ID, "CUSTOMER_PERSONAL", null, OnlineDurationModels.ZERO_SCOPE_KEY,
                "CUSTOMER_H5", "h5-tab-00001", null, "OPEN", started, lastSignal, lastSignal, 270);
        when(mapper.findOpenSessionsByInstance(USER_ID, "h5-tab-00001")).thenReturn(List.of(open));
        when(mapper.closeSession(SESSION_ID, idleEndOffset, "IDLE_TIMEOUT", idleEndOffset)).thenReturn(1);
        when(mapper.findIntervalsOverlappingDay(eq(USER_ID), eq("CUSTOMER_PERSONAL"),
                eq(OnlineDurationModels.ZERO_SCOPE_KEY), any(), any()))
                .thenReturn(List.of(new IntervalRow(started, idleEndOffset)));
        when(mapper.findDailyActiveSeconds(eq(USER_ID), eq("CUSTOMER_PERSONAL"),
                eq(OnlineDurationModels.ZERO_SCOPE_KEY), any())).thenReturn(270);

        service.leave(USER_ID, "h5-tab-00001", "CUSTOMER_H5", "IDLE_TIMEOUT");

        verify(mapper).closeSession(SESSION_ID, idleEndOffset, "IDLE_TIMEOUT", idleEndOffset);
        verify(mapper).upsertDaily(eq(USER_ID), eq("CUSTOMER_PERSONAL"), eq(null),
                eq(OnlineDurationModels.ZERO_SCOPE_KEY), any(), eq(300), eq(1), any(), eq(idleEndOffset));
        verify(mapper).upsertTotalDelta(eq(USER_ID), eq("CUSTOMER_PERSONAL"), eq(null),
                eq(OnlineDurationModels.ZERO_SCOPE_KEY), eq(30L), any(), eq(idleEndOffset));
    }

    @Test
    void staleSessionAfterNetworkDropIsNotInflatedAcrossOfflineGap() {
        PresenceMapper mapper = mock(PresenceMapper.class);
        OffsetDateTime started = OffsetDateTime.parse("2026-12-25T02:00:00Z");
        OffsetDateTime lastSignal = OffsetDateTime.parse("2026-12-25T02:01:00Z");
        // 30 分钟后设备才重新上线发心跳
        Instant reconnect = Instant.parse("2026-12-25T02:31:00Z");

        PresenceService service = new PresenceService(mapper, Clock.fixed(reconnect, ZoneOffset.UTC));
        when(mapper.findSubjectContext(USER_ID)).thenReturn(new SubjectContextRow(
                USER_ID, "王五", "ACTIVE", null, "CUSTOMER", "ACTIVE",
                false, false, false, true, false));
        OpenSessionRow staleOpen = new OpenSessionRow(
                SESSION_ID, USER_ID, "CUSTOMER_PERSONAL", null, OnlineDurationModels.ZERO_SCOPE_KEY,
                "CUSTOMER_ANDROID", "app-inst-0001", null, "OPEN", started, lastSignal, lastSignal, 60);
        List<OpenSessionRow> current = new ArrayList<>(List.of(staleOpen));
        when(mapper.findOpenSessionsByInstance(USER_ID, "app-inst-0001")).thenAnswer(inv -> List.copyOf(current));
        when(mapper.closeSession(eq(SESSION_ID), eq(lastSignal), eq("HEARTBEAT_EXPIRED"), any())).thenAnswer(inv -> {
            current.clear();
            return 1;
        });
        when(mapper.findIntervalsOverlappingDay(any(), anyString(), any(), any(), any()))
                .thenReturn(List.of(new IntervalRow(started, lastSignal)));
        when(mapper.findDailyActiveSeconds(any(), anyString(), any(), any())).thenReturn(60);

        service.heartbeat(USER_ID, null, null, "app-inst-0001", "CUSTOMER_ANDROID", 0, false, null);

        // 旧会话按最后一次心跳 02:01:00 截断关闭，不把断网 30 分钟算进去；随后在 02:31:00 开启全新会话
        verify(mapper).closeSession(eq(SESSION_ID), eq(lastSignal), eq("HEARTBEAT_EXPIRED"), any());
        verify(mapper).insertOpenSession(eq(USER_ID), eq("CUSTOMER_PERSONAL"), eq(null),
                eq("CUSTOMER_ANDROID"), eq("app-inst-0001"), any(), eq(OffsetDateTime.ofInstant(reconnect, ZoneOffset.UTC)));
        verify(mapper, never()).upsertTotalDelta(any(), anyString(), any(), any(), eq(1800L), any(), any());
        verify(mapper, org.mockito.Mockito.times(2)).upsertTotalDelta(
                any(), anyString(), any(), any(), eq(0L), any(), any());
    }
}
