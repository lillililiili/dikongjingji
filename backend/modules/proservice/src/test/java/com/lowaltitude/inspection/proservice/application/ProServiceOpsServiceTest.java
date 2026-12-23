package com.lowaltitude.inspection.proservice.application;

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
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.IdentityOrganization;
import com.lowaltitude.inspection.identity.domain.IdentityOrganizationPort;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsService.LineDraft;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsService.ServiceDraft;
import com.lowaltitude.inspection.proservice.infrastructure.persistence.ProServiceOpsMapper;
import com.lowaltitude.inspection.proservice.infrastructure.persistence.ProServiceOpsMapper.DetailRow;
import com.lowaltitude.inspection.proservice.infrastructure.persistence.ProServiceOpsMapper.ItemRow;
import com.lowaltitude.inspection.proservice.infrastructure.persistence.ProServiceOpsMapper.ServiceFields;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** 运营端“专业服务目录”的业务规则（S3-1）：价格组合、筛选项归属、上架必填、版本号、改动记录。 */
class ProServiceOpsServiceTest {

    private static final UUID OPERATOR = UUID.fromString("90000000-0000-4000-8000-0000000000b1");
    private static final UUID PROVIDER = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID SERVICE = UUID.fromString("a2000000-0000-4000-8000-000000000001");
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-11-23T02:00:00Z");

    private final ProServiceOpsMapper mapper = mock(ProServiceOpsMapper.class);
    private final IdentityOrganizationPort organizations = mock(IdentityOrganizationPort.class);
    private final ProServicePorts.CityDirectory cities = new ProServicePorts.CityDirectory() {
        @Override
        public Optional<String> cityName(String cityCode) {
            return cityCode.startsWith("37") ? Optional.of("城市" + cityCode) : Optional.empty();
        }

        @Override
        public Map<String, String> cityNames(Collection<String> cityCodes) {
            Map<String, String> names = new LinkedHashMap<>();
            cityCodes.forEach(code -> cityName(code).ifPresent(name -> names.put(code, name)));
            return names;
        }
    };
    private final java.util.Set<UUID> referenced = new java.util.HashSet<>();
    private final ProServiceOpsService service = new ProServiceOpsService(mapper, organizations, cities,
            (type, ids) -> java.util.Set.copyOf(referenced), Clock.fixed(Instant.parse("2026-11-23T02:00:00Z"), ZoneOffset.UTC));

    @BeforeEach
    void setUp() {
        when(organizations.findActiveOrganization(PROVIDER)).thenReturn(Optional.of(
                new IdentityOrganization(PROVIDER, "鹰眼智能巡检", "PROVIDER", null, false, java.util.Set.of("SERVICE_PROVIDER"))));
        when(mapper.insertService(any(), any(), any())).thenReturn(1);
        when(mapper.updateService(any(), any(), anyInt(), any())).thenReturn(1);
        when(mapper.updateStatus(any(), anyString(), anyInt(), any())).thenReturn(1);
        when(mapper.insertChange(any(), anyString(), anyString(), any(), anyString(), any())).thenReturn(1);
    }

    @Test
    void deletionChecksVersionReferencesAndHistoryAfterLockingTheService() {
        when(mapper.lockVersion(SERVICE)).thenReturn(2);
        assertThatThrownBy(() -> service.deleteDraft(SERVICE, 1, OPERATOR, "运营"))
                .isInstanceOfSatisfying(OpsException.class, e -> assertThat(e.error()).isEqualTo(ProServiceOpsError.VERSION_CONFLICT));
        referenced.add(SERVICE);
        assertThatThrownBy(() -> service.deleteDraft(SERVICE, 2, OPERATOR, "运营"))
                .isInstanceOfSatisfying(OpsException.class, e -> assertThat(e.error()).isEqualTo(ProServiceOpsError.NOT_DELETABLE));
        verify(mapper, never()).deleteDraft(any(), anyInt(), any());
        referenced.clear();
        assertThatThrownBy(() -> service.deleteDraft(SERVICE, 2, OPERATOR, "运营"))
                .isInstanceOfSatisfying(OpsException.class, e -> assertThat(e.error()).isEqualTo(ProServiceOpsError.NOT_DELETABLE));
        when(mapper.deleteDraft(eq(SERVICE), eq(2), any())).thenReturn(1);
        service.deleteDraft(SERVICE, 2, OPERATOR, "运营");
        verify(mapper).insertChange(eq(SERVICE), eq("DELETE"), anyString(), eq(OPERATOR), eq("运营"), any());
    }

    // 身份 V013：资质没审核通过的服务商，资料齐全也不能上架。
    @Test
    void aSuspendedProviderCannotPublish() {
        when(organizations.findActiveOrganization(PROVIDER)).thenReturn(Optional.of(
                new IdentityOrganization(PROVIDER, "新入驻服务商", "PROVIDER", null, true, java.util.Set.of("SERVICE_PROVIDER"))));
        when(mapper.findService(SERVICE)).thenReturn(row(SERVICE, "UNPUBLISHED", 2));
        when(mapper.findCities(SERVICE)).thenReturn(List.of("370500"));
        when(mapper.findItems(SERVICE)).thenReturn(List.of(new ItemRow("FACET", "PHOTOS", "照片", null),
                new ItemRow("STEP", null, "沟通需求", null)));

        assertThatThrownBy(() -> service.publish(SERVICE, 2, OPERATOR, "运营"))
                .isInstanceOfSatisfying(OpsException.class, refused ->
                        assertThat(refused.error()).isEqualTo(ProServiceOpsError.PROVIDER_NOT_QUALIFIED));
        verify(mapper, never()).updateStatus(any(), anyString(), anyInt(), any());
    }

    @Test
    void newServicesStartUnpublishedWithTheirItemsAndARecord() {
        when(mapper.findService(any())).thenAnswer(invocation -> row(invocation.getArgument(0), "UNPUBLISHED", 0));

        service.create(draft("AERIAL", List.of("VIDEO_FOOTAGE", "PHOTOS"), List.of("370500")), OPERATOR, "运营");

        ArgumentCaptor<ServiceFields> fields = ArgumentCaptor.forClass(ServiceFields.class);
        verify(mapper).insertService(any(), fields.capture(), eq(NOW));
        assertThat(fields.getValue().priceAmountMinor()).isEqualTo(180000L);
        assertThat(fields.getValue().priceUnit()).isEqualTo("/次起");
        verify(mapper).activateCity(any(), eq("370500"), eq(NOW));
        verify(mapper).deleteItems(any());
        verify(mapper).insertItem(any(), eq(new ItemRow("FACET", "VIDEO_FOOTAGE", "视频素材", null)), eq(10), eq(NOW));
        verify(mapper).insertItem(any(), eq(new ItemRow("FACET", "PHOTOS", "照片", null)), eq(20), eq(NOW));
        verify(mapper).insertItem(any(), eq(new ItemRow("OUTPUT", null, "成片", "1080P")), eq(10), eq(NOW));
        verify(mapper).insertItem(any(), eq(new ItemRow("STEP", null, "沟通需求", null)), eq(10), eq(NOW));
        verify(mapper).insertChange(any(), eq("CREATE"), eq("新建航拍服务“文旅航拍”（未上架）"), eq(OPERATOR), eq("运营"),
                eq(NOW));
    }

    @Test
    void inputsMustFitTheTypeAndThePriceMode() {
        assertThatThrownBy(() -> service.create(draft("AERIAL", List.of("ON_SITE"), List.of()), OPERATOR, "运营"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.create(draft("AERIAL", List.of(), List.of("110100")), OPERATOR, "运营"))
                .extracting(failure -> ((OpsException) failure).error()).isEqualTo(ProServiceOpsError.CITY_UNKNOWN);
        ServiceDraft noUnit = new ServiceDraft(PROVIDER, "AERIAL", "TOURISM", "文旅航拍", "景区宣传片", "PRICE_FROM",
                180000L, null, "含 1 架次", null, null, null, null, null, null, null, null, null, null, null, null, null);
        assertThatThrownBy(() -> service.create(noUnit, OPERATOR, "运营")).isInstanceOf(IllegalArgumentException.class);
        ServiceDraft unknownProvider = new ServiceDraft(UUID.randomUUID(), "AERIAL", "TOURISM", "文旅航拍", "景区宣传片",
                "PROJECT", null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
        assertThatThrownBy(() -> service.create(unknownProvider, OPERATOR, "运营"))
                .extracting(failure -> ((OpsException) failure).error())
                .isEqualTo(ProServiceOpsError.PROVIDER_UNKNOWN);
        verify(mapper, never()).insertService(any(), any(), any());
    }

    @Test
    void publishingNeedsCitiesFacetsAndSteps() {
        when(mapper.findService(SERVICE)).thenReturn(row(SERVICE, "UNPUBLISHED", 2));
        assertThatThrownBy(() -> service.publish(SERVICE, 2, OPERATOR, "运营"))
                .satisfies(failure -> assertThat(((OpsException) failure).details().get("missing"))
                        .isEqualTo(List.of("cities", "facets", "steps")));

        when(mapper.findCities(SERVICE)).thenReturn(List.of("370500"));
        when(mapper.findItems(SERVICE)).thenReturn(List.of(new ItemRow("FACET", "PHOTOS", "照片", null),
                new ItemRow("STEP", null, "沟通需求", null)));
        service.publish(SERVICE, 2, OPERATOR, "运营");
        verify(mapper).updateStatus(SERVICE, "PUBLISHED", 2, NOW);
        verify(mapper).insertChange(eq(SERVICE), eq("PUBLISH"), eq("上架“文旅航拍”"), eq(OPERATOR), eq("运营"), eq(NOW));

        assertThatThrownBy(() -> service.offline(SERVICE, 1, OPERATOR, "运营"))
                .extracting(failure -> ((OpsException) failure).error()).isEqualTo(ProServiceOpsError.VERSION_CONFLICT);
        assertThat(ProServiceOpsService.missing(false, 1, 1, 1)).containsExactly("provider");
    }

    @Test
    void publishedServicesStayCompleteAndUnchangedEditsWriteNothing() {
        when(mapper.findService(SERVICE)).thenReturn(row(SERVICE, "PUBLISHED", 5));
        when(mapper.findCities(SERVICE)).thenReturn(List.of("370500"));
        when(mapper.findItems(SERVICE)).thenReturn(List.of(new ItemRow("FACET", "VIDEO_FOOTAGE", "视频素材", null),
                new ItemRow("OUTPUT", null, "成片", "1080P"), new ItemRow("STEP", null, "沟通需求", null)));

        service.update(SERVICE, draft("AERIAL", List.of("VIDEO_FOOTAGE"), List.of("370500")), 5, OPERATOR, "运营");
        verify(mapper, never()).updateService(any(), any(), anyInt(), any());

        assertThatThrownBy(() -> service.update(SERVICE, draft("AERIAL", List.of("VIDEO_FOOTAGE"), List.of()), 5,
                OPERATOR, "运营"))
                .satisfies(failure -> assertThat(((OpsException) failure).details().get("missing"))
                        .isEqualTo(List.of("cities")));

        service.update(SERVICE, draft("AERIAL", List.of("VIDEO_FOOTAGE", "PHOTOS"), List.of("370500", "370100")), 5,
                OPERATOR, "运营");
        verify(mapper).updateService(eq(SERVICE), any(), eq(5), eq(NOW));
        verify(mapper).disableOtherCities(SERVICE, List.of("370500", "370100"), NOW);
        verify(mapper).insertChange(eq(SERVICE), eq("UPDATE"), eq("修改：上架城市（2 个）、筛选项"), eq(OPERATOR),
                eq("运营"), eq(NOW));
    }

    private static ServiceDraft draft(String type, List<String> facets, List<String> cityCodes) {
        return new ServiceDraft(PROVIDER, type, "TOURISM", " 文旅航拍 ", "景区宣传片", "PRICE_FROM", 180000L, "/次起",
                "含 1 架次", null, 0, cityCodes, List.of(), facets, List.of(), List.of(), List.of(),
                List.of(new LineDraft("成片", "1080P")), List.of(), List.of(), List.of("沟通需求"), List.of());
    }

    private static DetailRow row(UUID id, String status, int version) {
        return new DetailRow(id, status, version, NOW, false, PROVIDER, "AERIAL", "TOURISM", "文旅航拍", "景区宣传片",
                "PRICE_FROM", 180000L, "/次起", "含 1 架次", null, 0, null, "REQUEST_QUOTE");
    }

    // ---- 批量导入（模板 06g–06i） ----

    @Test
    void importCreatesAServiceWithItsCitiesAndItems() {
        when(mapper.serviceExists(SERVICE)).thenReturn(false);
        when(mapper.upsertService(any(), anyString(), any(), any())).thenReturn(1);

        List<ProServiceImport.Written> written = service.importServices(List.of(imported(SERVICE, "P1", "PUBLISHED",
                List.of("370500", "370100", "370500"),
                List.of(new ProServiceImport.Item("FACET", "PHOTOS", "照片", null, 10),
                        new ProServiceImport.Item("STEP", null, "沟通需求", null, 10),
                        new ProServiceImport.Item("OUTPUT", null, "成片", "4K 视频", 20)))),
                "批次 abcd1234", OPERATOR, "平台运营（示例）");

        assertThat(written).containsExactly(new ProServiceImport.Written("P1", SERVICE, true));
        ArgumentCaptor<ServiceFields> fields = ArgumentCaptor.forClass(ServiceFields.class);
        verify(mapper).upsertService(eq(SERVICE), eq("PUBLISHED"), fields.capture(), eq(NOW));
        assertThat(fields.getValue().type()).isEqualTo("AERIAL");
        assertThat(fields.getValue().priceAmountMinor()).isEqualTo(180000L);
        assertThat(fields.getValue().priceUnit()).isEqualTo("/次起");
        assertThat(fields.getValue().warrantyText()).isNull();
        // 城市整份替换（去重）；条目整组重建。
        verify(mapper).disableOtherCities(SERVICE, List.of("370500", "370100"), NOW);
        verify(mapper).activateCity(SERVICE, "370500", NOW);
        verify(mapper).activateCity(SERVICE, "370100", NOW);
        verify(mapper).deleteItems(SERVICE);
        verify(mapper).insertItem(SERVICE, new ItemRow("FACET", "PHOTOS", "照片", null), 10, NOW);
        verify(mapper).insertItem(SERVICE, new ItemRow("OUTPUT", null, "成片", "4K 视频"), 20, NOW);
        verify(mapper).insertChange(eq(SERVICE), eq("IMPORT"),
                eq("批量导入（批次 abcd1234）新建航拍服务“文旅航拍”，城市 2 个，状态 PUBLISHED"), eq(OPERATOR),
                eq("平台运营（示例）"), eq(NOW));
    }

    @Test
    void importingTheSameIdAgainUpdatesAndLeavesItemsAloneWhenNotGiven() {
        when(mapper.serviceExists(SERVICE)).thenReturn(true);
        when(mapper.upsertService(any(), anyString(), any(), any())).thenReturn(1);

        List<ProServiceImport.Written> written = service.importServices(List.of(imported(SERVICE, "P1", "UNPUBLISHED",
                List.of(), null)), "批次 abcd1234", OPERATOR, "运营");

        assertThat(written).containsExactly(new ProServiceImport.Written("P1", SERVICE, false));
        verify(mapper).upsertService(eq(SERVICE), eq("UNPUBLISHED"), any(), eq(NOW));
        verify(mapper).disableOtherCities(SERVICE, List.of(), NOW);
        verify(mapper, never()).activateCity(any(), anyString(), any());
        verify(mapper, never()).deleteItems(any());
        verify(mapper, never()).insertItem(any(), any(), anyInt(), any());
        verify(mapper).insertChange(eq(SERVICE), eq("IMPORT"), anyString(), eq(OPERATOR), eq("运营"), eq(NOW));
    }

    @Test
    void importGivenAnEmptyItemTableClearsItemsAndProjectPricingDropsAmountAndUnit() {
        when(mapper.serviceExists(SERVICE)).thenReturn(true);
        when(mapper.upsertService(any(), anyString(), any(), any())).thenReturn(1);

        ProServiceImport.Service base = imported(SERVICE, "P1", "PUBLISHED", List.of("370500"), List.of());
        service.importServices(List.of(new ProServiceImport.Service(base.serviceId(), base.reference(),
                base.providerId(), base.type(), base.categoryCode(), base.title(), base.summary(), "PROJECT", 5L,
                "/次", null, null, 0, base.status(), base.cityCodes(), base.items())), "批次", OPERATOR, "运营");

        ArgumentCaptor<ServiceFields> fields = ArgumentCaptor.forClass(ServiceFields.class);
        verify(mapper).upsertService(eq(SERVICE), eq("PUBLISHED"), fields.capture(), eq(NOW));
        assertThat(fields.getValue().priceMode()).isEqualTo("PROJECT");
        assertThat(fields.getValue().priceAmountMinor()).isNull();
        assertThat(fields.getValue().priceUnit()).isNull();
        verify(mapper).deleteItems(SERVICE);
        verify(mapper, never()).insertItem(any(), any(), anyInt(), any());

        assertThatThrownBy(() -> service.importServices(List.of(imported(SERVICE, "P1", "DRAFT", List.of(), null)),
                "批次", OPERATOR, "运营")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.importServices(List.of(new ProServiceImport.Service(SERVICE, "P1", null,
                "AERIAL", "TOURISM", "文旅航拍", "景区宣传片", "PROJECT", null, null, null, null, 0, "PUBLISHED",
                List.of(), null)), "批次", OPERATOR, "运营")).isInstanceOf(IllegalArgumentException.class);
        verify(mapper, org.mockito.Mockito.times(1)).upsertService(any(), anyString(), any(), any());
    }

    private static ProServiceImport.Service imported(UUID id, String reference, String status, List<String> cityCodes,
                                                     List<ProServiceImport.Item> items) {
        return new ProServiceImport.Service(id, reference, PROVIDER, "AERIAL", "TOURISM", "文旅航拍", "景区宣传片",
                "PRICE_FROM", 180000L, "/次起", "含 1 架次", null, 0, status, cityCodes, items);
    }
}
