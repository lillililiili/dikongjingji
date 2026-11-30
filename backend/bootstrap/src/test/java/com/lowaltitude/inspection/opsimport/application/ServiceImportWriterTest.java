package com.lowaltitude.inspection.opsimport.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.application.catalog.InspectionCatalogImport;
import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsService;
import com.lowaltitude.inspection.application.provider.InspectionProviderProfiles;
import com.lowaltitude.inspection.proservice.application.ProServiceImport;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsService;
import org.assertj.core.groups.Tuple;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** 批量导入 SERVICES 类的写入器：记录映射到巡检、专业服务两个模块的导入记录，结果映射回导入工具的改动记录。 */
class ServiceImportWriterTest {

    private static final UUID OPERATOR = UUID.fromString("90000000-0000-4000-8000-0000000000b1");
    private static final UUID PROVIDER = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID INSPECTION = UUID.fromString("33333333-3333-3333-3333-333333333333");
    private static final UUID PRO = UUID.fromString("a2000000-0000-4000-8000-000000000001");
    private static final OpsImportPorts.Actor ACTOR = new OpsImportPorts.Actor(OPERATOR, "平台运营（示例）");

    private final InspectionProviderProfiles profiles = mock(InspectionProviderProfiles.class);
    private final InspectionCatalogOpsService inspection = mock(InspectionCatalogOpsService.class);
    private final ProServiceOpsService proServices = mock(ProServiceOpsService.class);
    private final ServiceImportWriter writer = new ServiceImportWriter(profiles, inspection, proServices);

    @Test
    void mapsRecordsIntoEachModuleAndTheResultsBack() {
        when(profiles.importProfiles(anyList())).thenReturn(List.of(new InspectionCatalogImport.Written(
                InspectionCatalogImport.Kind.PROVIDER_PROFILE, "ORG-A", PROVIDER, true)));
        when(inspection.importServices(anyList(), eq("批次 abcd1234"), eq(OPERATOR), eq("平台运营（示例）")))
                .thenReturn(List.of(new InspectionCatalogImport.Written(InspectionCatalogImport.Kind.SERVICE, "S1",
                        INSPECTION, false)));
        when(proServices.importServices(anyList(), eq("批次 abcd1234"), eq(OPERATOR), eq("平台运营（示例）")))
                .thenReturn(List.of(new ProServiceImport.Written("P1", PRO, true)));

        List<OpsImportPorts.Written> written = writer.write(new ServiceImportRecords.Batch(
                List.of(new ServiceImportRecords.ProviderProfile(PROVIDER, "ORG-A", "https://media.example/a.png",
                        "民用无人机运营合格证", "十人团队")),
                List.of(new ServiceImportRecords.InspectionService(INSPECTION, "S1", PROVIDER, null, "电力巡检", "POWER",
                        "高精度", null, "370500", "PER_VISIT", 99900L, "VISIT", "次", null, "RESERVABLE", "RESERVE", null,
                        true, "ACTIVE",
                        List.of(new ServiceImportRecords.ServiceCity("370500", 118.67, 37.43)), List.of("UAV"),
                        List.of(new ServiceImportRecords.DetailItem("PROCESS", "BOOK", "预约", null,
                                "https://cdn.example.com/b.jpg", 10)),
                        null)),
                List.of(new ServiceImportRecords.ProService(PRO, "P1", PROVIDER, "AERIAL", "TOURISM", "文旅航拍",
                        "景区宣传片", "PRICE_FROM", 180000L, "/次起", "含 1 架次", null, 5, "PUBLISHED", List.of("370500"),
                        null))),
                "批次 abcd1234", ACTOR);

        assertThat(written).extracting(OpsImportPorts.Written::kind, OpsImportPorts.Written::reference,
                        OpsImportPorts.Written::targetId, OpsImportPorts.Written::created)
                .containsExactly(Tuple.tuple(OpsImportRefKind.PROVIDER_PROFILE, "ORG-A", PROVIDER, true),
                        Tuple.tuple(OpsImportRefKind.INSPECTION_SERVICE, "S1", INSPECTION, false),
                        Tuple.tuple(OpsImportRefKind.PRO_SERVICE, "P1", PRO, true));

        ArgumentCaptor<List<InspectionCatalogImport.ProviderProfile>> profileRecords = ArgumentCaptor.captor();
        org.mockito.Mockito.verify(profiles).importProfiles(profileRecords.capture());
        assertThat(profileRecords.getValue()).containsExactly(new InspectionCatalogImport.ProviderProfile(PROVIDER,
                "ORG-A", "https://media.example/a.png", "民用无人机运营合格证", "十人团队"));

        ArgumentCaptor<List<InspectionCatalogImport.Service>> inspectionRecords = ArgumentCaptor.captor();
        org.mockito.Mockito.verify(inspection).importServices(inspectionRecords.capture(), eq("批次 abcd1234"),
                eq(OPERATOR), eq("平台运营（示例）"));
        InspectionCatalogImport.Service service = inspectionRecords.getValue().get(0);
        assertThat(service.serviceId()).isEqualTo(INSPECTION);
        assertThat(service.cities()).containsExactly(new InspectionCatalogImport.ServiceCity("370500", 118.67, 37.43));
        assertThat(service.methodCodes()).containsExactly("UAV");
        assertThat(service.detailItems()).containsExactly(new InspectionCatalogImport.DetailItem("PROCESS", "BOOK",
                "预约", null, "https://cdn.example.com/b.jpg", 10));
        // 没带预约项目表：null 原样传给模块（原有的不动）。
        assertThat(service.bookingItems()).isNull();

        ArgumentCaptor<List<ProServiceImport.Service>> proRecords = ArgumentCaptor.captor();
        org.mockito.Mockito.verify(proServices).importServices(proRecords.capture(), eq("批次 abcd1234"), eq(OPERATOR),
                eq("平台运营（示例）"));
        ProServiceImport.Service pro = proRecords.getValue().get(0);
        assertThat(pro).isEqualTo(new ProServiceImport.Service(PRO, "P1", PROVIDER, "AERIAL", "TOURISM", "文旅航拍",
                "景区宣传片", "PRICE_FROM", 180000L, "/次起", "含 1 架次", null, 5, "PUBLISHED", List.of("370500"), null));
    }

    @Test
    void itemTablesThatWereGivenArePassedAsListsEvenWhenEmpty() {
        InspectionCatalogImport.Service service = ServiceImportWriter.inspection(new ServiceImportRecords.InspectionService(
                INSPECTION, "S1", PROVIDER, "PROV-1", "电力巡检", "POWER", null, null, "370500", "PROJECT_QUOTE", null,
                null, null, null, "AVAILABLE", "REQUEST_QUOTE", null, false, "DISABLED", List.of(), List.of(),
                List.of(), List.of(new ServiceImportRecords.BookingItem("TOWER", "杆塔本体", "看锈蚀", 10))));
        assertThat(service.detailItems()).isEmpty();
        assertThat(service.bookingItems()).containsExactly(new InspectionCatalogImport.BookingItem("TOWER", "杆塔本体",
                "看锈蚀", 10));

        ProServiceImport.Service pro = ServiceImportWriter.proService(new ServiceImportRecords.ProService(PRO, "P1",
                PROVIDER, "SURVEY", "TERRAIN", "地形测绘", "正射影像", "PROJECT", null, null, null, null, 0, "UNPUBLISHED",
                List.of(), List.of(new ServiceImportRecords.ProServiceItem("FACET", "ORTHOPHOTO", "正射影像", null, 10))));
        assertThat(pro.items()).containsExactly(new ProServiceImport.Item("FACET", "ORTHOPHOTO", "正射影像", null, 10));
    }
}
