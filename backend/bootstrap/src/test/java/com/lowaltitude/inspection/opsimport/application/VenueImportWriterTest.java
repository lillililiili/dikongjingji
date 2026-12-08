package com.lowaltitude.inspection.opsimport.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.experience.application.OnlineExperienceOpsService;
import com.lowaltitude.inspection.experience.application.ops.VenueImport;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsService;
import com.lowaltitude.inspection.ops.CatalogReferenceGuard;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.OpsTestSupport;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** VENUES 类写入器：把导入记录交给体验模块和线上体验项目服务，把结果映射回导入工具的三类对象。 */
class VenueImportWriterTest {

    private static final UUID VENUE = UUID.fromString("b2000000-0000-4000-8000-000000000001");
    private static final UUID PROJECT = UUID.fromString("b4000000-0000-4000-8000-000000000101");
    private static final UUID OPERATOR_ORG = UUID.fromString("a1000000-0000-4000-8000-000000000004");
    private static final UUID PRODUCT = UUID.fromString("c2000000-0000-4000-8000-000000000101");
    private static final UUID ITEM = UUID.fromString("d1000000-0000-4000-8000-000000000001");
    private static final OpsImportPorts.Actor ACTOR = new OpsImportPorts.Actor(OpsTestSupport.OPERATOR_ID,
            OpsTestSupport.OPERATOR_NAME);

    private final VenueOpsService venues = mock(VenueOpsService.class);
    private final OnlineExperienceOpsService experiences = mock(OnlineExperienceOpsService.class);
    private final CatalogReferenceGuard references = mock(CatalogReferenceGuard.class);
    private final VenueImportWriter writer = new VenueImportWriter(venues, experiences, references);

    @Test
    void recordsAreHandedToBothServicesAndResultsComeBackAsVenueProjectAndItem() {
        when(references.allowsReference("PRODUCT", PRODUCT)).thenReturn(true);
        OffsetDateTime starts = OffsetDateTime.parse("2026-12-06T01:00:00Z");
        when(venues.importVenues(any(), eq("批次 abcd1234"), any())).thenReturn(List.of(
                new VenueImport.Written(VenueImport.Kind.VENUE, "V1", VENUE, true),
                new VenueImport.Written(VenueImport.Kind.PROJECT, "P1", PROJECT, false)));
        when(experiences.importItems(any(), eq("批次 abcd1234"), any())).thenReturn(List.of(
                new OnlineExperienceOpsService.Imported("图形化编程软件试用", ITEM, true)));

        List<OpsImportPorts.Written> written = writer.write(new VenueImportRecords.Batch(
                List.of(new VenueImportRecords.Venue(VENUE, "V1", OPERATOR_ORG, "体验馆", null, "370500", "示例路 66 号",
                        118.67, 37.43, null, "09:30–18:00", 0, "PUBLISHED",
                        List.of(new VenueImportRecords.InfoItem("入口", "东门入场", 10)),
                        List.of(new VenueImportRecords.Project(PROJECT, "P1", "机器人避障闯关", 30, 6, 8, "限 6 岁以上", 3900,
                                10, "ACTIVE", List.of(new VenueImportRecords.Session(starts, starts.plusMinutes(30), 8,
                                "ACTIVE")))),
                        null)),
                List.of(new VenueImportRecords.ExperienceItem("SOFTWARE_TRIAL", "图形化编程软件试用", "摘要", null, true, PRODUCT,
                        20, "DRAFT"))), "批次 abcd1234", ACTOR);

        assertThat(written).containsExactly(
                new OpsImportPorts.Written(OpsImportRefKind.VENUE, "V1", VENUE, true),
                new OpsImportPorts.Written(OpsImportRefKind.VENUE_PROJECT, "P1", PROJECT, false),
                new OpsImportPorts.Written(OpsImportRefKind.EXPERIENCE_ITEM, "图形化编程软件试用", ITEM, true));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<VenueImport.Venue>> venueRecords = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<VenueOpsService.Operator> operator = ArgumentCaptor.forClass(VenueOpsService.Operator.class);
        verify(venues).importVenues(venueRecords.capture(), eq("批次 abcd1234"), operator.capture());
        assertThat(operator.getValue()).isEqualTo(new VenueOpsService.Operator(OpsTestSupport.OPERATOR_ID,
                OpsTestSupport.OPERATOR_NAME));
        VenueImport.Venue venue = venueRecords.getValue().get(0);
        assertThat(venue).isEqualTo(new VenueImport.Venue(VENUE, "V1", OPERATOR_ORG, "体验馆", null, "370500",
                "示例路 66 号", 118.67, 37.43, null, "09:30–18:00", 0, "PUBLISHED",
                List.of(new VenueImport.InfoItem("入口", "东门入场", 10)),
                List.of(new VenueImport.Project(PROJECT, "P1", "机器人避障闯关", 30, 6, 8, "限 6 岁以上", 3900, 10, "ACTIVE",
                        List.of(new VenueImport.Session(starts, starts.plusMinutes(30), 8, "ACTIVE")))),
                null));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<OnlineExperienceOpsService.ImportItem>> items = ArgumentCaptor.forClass(List.class);
        verify(experiences).importItems(items.capture(), eq("批次 abcd1234"),
                eq(new OpsActor(OpsTestSupport.OPERATOR_ID, OpsTestSupport.OPERATOR_NAME)));
        assertThat(items.getValue()).containsExactly(new OnlineExperienceOpsService.ImportItem("SOFTWARE_TRIAL",
                "图形化编程软件试用", "摘要", null, true, PRODUCT, 20, "DRAFT"));
    }

    @Test
    void aDeletedProductIsRejectedBeforeTheBatchIsWritten() {
        var device = new VenueImportRecords.Device("DRONE", "教学机", null, null, "DISPLAY_ONLY", PRODUCT, 0, "ACTIVE");
        var venue = new VenueImportRecords.Venue(VENUE, "V1", OPERATOR_ORG, "体验馆", null, "370500", "地址",
                null, null, null, null, 0, "DRAFT", null, List.of(), List.of(device));
        var batch = new VenueImportRecords.Batch(List.of(venue), List.of());
        assertThatThrownBy(() -> writer.write(batch, "test", ACTOR))
                .isInstanceOf(com.lowaltitude.inspection.ops.common.OpsException.class);
        verify(references).allowsReference("PRODUCT", PRODUCT);
        org.mockito.Mockito.verifyNoInteractions(venues, experiences);
    }

    @Test
    void nullTablesStayNullAndGivenEmptyTablesStayEmpty() {
        VenueImport.Venue untouched = VenueImportWriter.venue(new VenueImportRecords.Venue(VENUE, "V1", OPERATOR_ORG,
                "体验馆", null, "370500", "地址", null, null, null, null, 0, "DRAFT", null,
                List.of(new VenueImportRecords.Project(PROJECT, "P1", "项目", 30, null, 8, null, 0, 0, "ACTIVE", null)),
                null));
        assertThat(untouched.infoItems()).isNull();
        assertThat(untouched.devices()).isNull();
        assertThat(untouched.projects().get(0).sessions()).isNull();

        VenueImport.Venue replaced = VenueImportWriter.venue(new VenueImportRecords.Venue(VENUE, "V1", OPERATOR_ORG,
                "体验馆", null, "370500", "地址", null, null, null, null, 0, "DRAFT", List.of(),
                List.of(new VenueImportRecords.Project(PROJECT, "P1", "项目", 30, null, 8, null, 0, 0, "ACTIVE",
                        List.of())),
                List.of(new VenueImportRecords.Device("DRONE", "教学机", null, null, "DISPLAY_ONLY", null, 0, "ACTIVE"))));
        assertThat(replaced.infoItems()).isEmpty();
        assertThat(replaced.projects().get(0).sessions()).isEmpty();
        assertThat(replaced.devices()).containsExactly(new VenueImport.Device("DRONE", "教学机", null, null,
                "DISPLAY_ONLY", null, 0, "ACTIVE"));
    }
}
