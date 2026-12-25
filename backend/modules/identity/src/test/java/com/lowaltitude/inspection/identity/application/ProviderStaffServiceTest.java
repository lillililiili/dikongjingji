package com.lowaltitude.inspection.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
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

import com.lowaltitude.inspection.identity.application.ProviderStaffException.Error;
import com.lowaltitude.inspection.identity.application.ProviderStaffService.StaffRole;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProviderStaffMapper;
import com.lowaltitude.inspection.identity.infrastructure.persistence.ProviderStaffMapper.StaffRow;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ProviderStaffServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-25T03:00:00Z");
    private static final OffsetDateTime AT = OffsetDateTime.ofInstant(NOW, ZoneOffset.UTC);
    private static final UUID ORG = UUID.fromString("10000000-0000-4000-8000-000000000001");
    private static final UUID ADMIN_1 = UUID.fromString("20000000-0000-4000-8000-000000000001");
    private static final UUID ADMIN_2 = UUID.fromString("20000000-0000-4000-8000-000000000002");
    private static final UUID STAFF_1 = UUID.fromString("30000000-0000-4000-8000-000000000001");

    private final ProviderStaffMapper mapper = mock(ProviderStaffMapper.class);
    private final List<UUID> revokedUsers = new ArrayList<>();
    private final ProviderStaffService service = new ProviderStaffService(
            mapper, raw -> "hashed:" + raw, revokedUsers::add, Clock.fixed(NOW, ZoneOffset.UTC));

    @BeforeEach
    void setUp() {
        when(mapper.lockActiveProviderOrganization(ORG)).thenReturn(ORG);
        when(mapper.findActiveAdminDisplayName(ORG, ADMIN_1)).thenReturn("主账号王经理");
    }

    @Test
    void nonAdminStaffIsRejectedWithForbidden() {
        when(mapper.findActiveAdminDisplayName(ORG, STAFF_1)).thenReturn(null);

        assertThatThrownBy(() -> service.list(ORG, STAFF_1))
                .isInstanceOf(ProviderStaffException.class)
                .extracting(e -> ((ProviderStaffException) e).error())
                .isEqualTo(Error.FORBIDDEN);
    }

    @Test
    void createsNormalStaffAndMultipleAdminsWithOneTimePassword() {
        UUID newId = UUID.fromString("30000000-0000-4000-8000-000000000099");
        when(mapper.countActiveAndDisabledStaff(ORG)).thenReturn(2L);
        when(mapper.insertStaffUser(eq("shop-clerk-1"), eq("店员小李"), anyString(), eq(ORG), eq(AT)))
                .thenReturn(newId);
        when(mapper.lockStaff(ORG, newId)).thenReturn(
                new StaffRow(newId, "shop-clerk-1", "店员小李", "STAFF", "ACTIVE", 0, AT));

        var created = service.create(ORG, ADMIN_1, UUID.randomUUID(), "shop-clerk-1", "店员小李", "STAFF");

        assertThat(created.initialPassword()).hasSize(12);
        assertThat(created.staff().role()).isEqualTo(StaffRole.STAFF);
        verify(mapper).grantOrganizationRole(newId, "PROVIDER_OPERATOR", ORG);
        verify(mapper, never()).grantOrganizationRole(newId, "PROVIDER_ADMIN", ORG);
    }

    @Test
    void protectsLastActiveAdminFromBeingDemotedOrDisabled() {
        when(mapper.lockStaff(ORG, ADMIN_1)).thenReturn(
                new StaffRow(ADMIN_1, "main-admin", "主账号王经理", "ADMIN", "ACTIVE", 1, AT));
        when(mapper.countOtherActiveAdmins(ORG, ADMIN_1)).thenReturn(0L);

        assertThatThrownBy(() -> service.update(ORG, ADMIN_1, ADMIN_1, UUID.randomUUID(), 1, "主账号王经理", "STAFF"))
                .isInstanceOf(ProviderStaffException.class)
                .extracting(e -> ((ProviderStaffException) e).error())
                .isEqualTo(Error.LAST_ADMIN);

        // 也不能停用自己
        assertThatThrownBy(() -> service.changeStatus(ORG, ADMIN_1, ADMIN_1, UUID.randomUUID(), 1, "DISABLED"))
                .isInstanceOf(ProviderStaffException.class)
                .extracting(e -> ((ProviderStaffException) e).error())
                .isEqualTo(Error.CANNOT_DISABLE_SELF);
    }

    @Test
    void mustDisableStaffBeforeSoftDeletionAndDisablingRevokesPresenceSessions() {
        when(mapper.lockStaff(ORG, ADMIN_2)).thenReturn(
                new StaffRow(ADMIN_2, "second-admin", "副店长", "ADMIN", "ACTIVE", 0, AT));
        when(mapper.countOtherActiveAdmins(ORG, ADMIN_2)).thenReturn(1L);
        when(mapper.updateMemberStatus(ORG, ADMIN_2, "DISABLED", 0, AT)).thenReturn(1);

        // 未停用前直接删除拒绝
        assertThatThrownBy(() -> service.delete(ORG, ADMIN_1, ADMIN_2, UUID.randomUUID(), 0))
                .isInstanceOf(ProviderStaffException.class)
                .extracting(e -> ((ProviderStaffException) e).error())
                .isEqualTo(Error.MUST_DISABLE_FIRST);

        // 存在另一名在用管理员 ADMIN_1，因此允许停用 ADMIN_2
        when(mapper.lockStaff(ORG, ADMIN_2))
                .thenReturn(new StaffRow(ADMIN_2, "second-admin", "副店长", "ADMIN", "ACTIVE", 0, AT))
                .thenReturn(new StaffRow(ADMIN_2, "second-admin", "副店长", "ADMIN", "DISABLED", 1, AT));
        service.changeStatus(ORG, ADMIN_1, ADMIN_2, UUID.randomUUID(), 0, "DISABLED");
        assertThat(revokedUsers).containsExactly(ADMIN_2);

        // 停用后允许软删除并释放登录名
        when(mapper.softDeleteMember(ORG, ADMIN_2, 1, AT)).thenReturn(1);
        service.delete(ORG, ADMIN_1, ADMIN_2, UUID.randomUUID(), 1);
        verify(mapper).releaseDeletedUserLoginName(ADMIN_2, AT);
        verify(mapper, never()).bumpMemberVersion(eq(ORG), eq(ADMIN_2), anyInt(), any());
    }
}
