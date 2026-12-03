package com.lowaltitude.inspection.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.activity.application.ProviderActivityController;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsService;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews;
import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsService;
import com.lowaltitude.inspection.application.catalog.ProviderInspectionCatalogController;
import com.lowaltitude.inspection.course.application.ProviderCourseController;
import com.lowaltitude.inspection.course.application.ops.CourseOpsService;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews;
import com.lowaltitude.inspection.experience.application.ProviderVenueController;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsService;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.ProviderMediaController;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsService;
import com.lowaltitude.inspection.proservice.application.ProviderProServiceController;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 机构工作台五类供给与素材/视频控制器测试：验证必须为含有效机构的 PROVIDER_OPERATOR，且所有操作强制按令牌机构隔离。
 */
class ProviderSupplyControllerTest {

    private static final UUID SPOOFED_ORG = UUID.fromString("deadbeef-0000-4000-8000-000000000099");

    private final OpsMediaService mediaService = mock(OpsMediaService.class);
    private final VenueOpsService venueService = mock(VenueOpsService.class);
    private final CourseOpsService courseService = mock(CourseOpsService.class);
    private final InspectionCatalogOpsService inspectionService = mock(InspectionCatalogOpsService.class);
    private final ProServiceOpsService proService = mock(ProServiceOpsService.class);
    private final ActivityOpsService activityService = mock(ActivityOpsService.class);

    private final OpsActors actors = OpsTestSupport.actors();
    private final MockMvc mockMvc = OpsTestSupport.mockMvc(
            new ProviderMediaController(mediaService, actors),
            new ProviderVenueController(venueService, actors),
            new ProviderCourseController(courseService, actors),
            new ProviderInspectionCatalogController(inspectionService, actors),
            new ProviderProServiceController(proService, actors),
            new ProviderActivityController(activityService, actors)
    );

    @Test
    void rejectsNonProviderRolesMissingOrgAndDisabledAccounts() throws Exception {
        var withoutOrg = OpsTestSupport.signedInOrg(OpsTestSupport.PROVIDER_ACCOUNT_ID, null, "PROVIDER_OPERATOR");
        var disabledProvider = OpsTestSupport.signedInOrg(UUID.randomUUID(), OpsTestSupport.PROVIDER_ORG,
                "PROVIDER_OPERATOR");

        for (var who : List.of(OpsTestSupport.operator(), OpsTestSupport.support(), withoutOrg, disabledProvider)) {
            for (String path : List.of(
                    "/api/v1/provider/venues",
                    "/api/v1/provider/venue-bookings",
                    "/api/v1/provider/courses",
                    "/api/v1/provider/inspection/services",
                    "/api/v1/provider/pro-services",
                    "/api/v1/provider/activities",
                    "/api/v1/provider/activity-enrollments"
            )) {
                mockMvc.perform(get(path).principal(who))
                        .andExpect(status().isForbidden())
                        .andExpect(jsonPath("$.code").value("COMMON_FORBIDDEN"));
            }
        }
        verifyNoInteractions(mediaService, venueService, courseService, inspectionService, proService, activityService);
    }

    @Test
    void bindsTokenOrganizationAcrossAllFiveSupplyControllersAndBookings() throws Exception {
        UUID key = UUID.randomUUID();
        when(venueService.createVenueForOperator(eq(OpsTestSupport.PROVIDER_ORG), eq(key), any(), any()))
                .thenReturn(new VenueOpsService.Created(null, true));

        mockMvc.perform(post("/api/v1/provider/venues")
                        .principal(OpsTestSupport.provider())
                        .header("Idempotency-Key", key.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"operatorId\":null,\"name\":\"示例飞行馆\",\"cityCode\":\"370500\",\"address\":\"东营路 1 号\"}"))
                .andExpect(status().isCreated());
        verify(venueService).createVenueForOperator(eq(OpsTestSupport.PROVIDER_ORG), eq(key), any(),
                eq(new VenueOpsService.Operator(OpsTestSupport.PROVIDER_ACCOUNT_ID, OpsTestSupport.PROVIDER_NAME)));

        mockMvc.perform(get("/api/v1/provider/venue-bookings?status=CONFIRMED&keyword=VEN-")
                        .principal(OpsTestSupport.provider()))
                .andExpect(status().isOk());
        verify(venueService).operatorBookings(OpsTestSupport.PROVIDER_ORG, null, "CONFIRMED", "VEN-", 1, 20);

        mockMvc.perform(post("/api/v1/provider/courses")
                        .principal(OpsTestSupport.provider())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"ONLINE\",\"topic\":\"DRONE\",\"title\":\"无人机实操课\",\"organizationId\":\"" + SPOOFED_ORG + "\"}"))
                .andExpect(status().isCreated());
        ArgumentCaptor<CourseOpsViews.CreateCommand> courseCmd =
                ArgumentCaptor.forClass(CourseOpsViews.CreateCommand.class);
        verify(courseService).createForOrg(eq(OpsTestSupport.PROVIDER_ORG), courseCmd.capture(),
                eq(new CourseOpsViews.Operator(OpsTestSupport.PROVIDER_ACCOUNT_ID, OpsTestSupport.PROVIDER_NAME)));
        assertThat(courseCmd.getValue().organizationId()).isEqualTo(OpsTestSupport.PROVIDER_ORG);

        mockMvc.perform(post("/api/v1/provider/inspection/services")
                        .principal(OpsTestSupport.provider())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"providerId\":null,\"title\":\"园区巡检\",\"cityCodes\":[\"370500\"]}"))
                .andExpect(status().isCreated());
        verify(inspectionService).createServiceForProvider(eq(OpsTestSupport.PROVIDER_ORG), any(),
                eq(OpsTestSupport.PROVIDER_ACCOUNT_ID), eq(OpsTestSupport.PROVIDER_NAME));

        mockMvc.perform(post("/api/v1/provider/pro-services")
                        .principal(OpsTestSupport.provider())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"providerId\":\"" + SPOOFED_ORG + "\",\"type\":\"AERIAL\",\"categoryCode\":\"TOURISM\","
                                + "\"title\":\"航拍服务\",\"summary\":\"宣传片航拍\",\"priceMode\":\"PROJECT\"}"))
                .andExpect(status().isCreated());
        verify(proService).createForProvider(eq(OpsTestSupport.PROVIDER_ORG), any(),
                eq(OpsTestSupport.PROVIDER_ACCOUNT_ID), eq(OpsTestSupport.PROVIDER_NAME));

        mockMvc.perform(post("/api/v1/provider/activities")
                        .principal(OpsTestSupport.provider())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"STUDY_TOUR\",\"title\":\"研学营\",\"organizerId\":null,"
                                + "\"cityCode\":\"370500\",\"venueName\":\"基地\",\"venueAddress\":\"1号\",\"priceMode\":\"FREE\"}"))
                .andExpect(status().isCreated());
        verify(activityService).createForOrganizer(eq(OpsTestSupport.PROVIDER_ORG), any(),
                eq(new ActivityOpsViews.Operator(OpsTestSupport.PROVIDER_ACCOUNT_ID, OpsTestSupport.PROVIDER_NAME)));

        mockMvc.perform(get("/api/v1/provider/activity-enrollments?status=ACTIVE&keyword=ACT-")
                        .principal(OpsTestSupport.provider()))
                .andExpect(status().isOk());
        verify(activityService).organizerTickets(OpsTestSupport.PROVIDER_ORG, null, "ACTIVE", "ACT-", 1, 20);
    }

    @Test
    void providerUploadsMediaAndCourseVideoThroughProviderMediaEndpoint() throws Exception {
        byte[] mp4 = new byte[] {0, 0, 0, 24, 'f', 't', 'y', 'p'};
        MockMultipartFile file = new MockMultipartFile("file", "lesson1.mp4", "video/mp4", mp4);
        when(mediaService.upload(eq(mp4), any())).thenReturn(
                new OpsMediaService.OpsMediaView("https://media.example.com/lesson1.mp4", "lesson1.mp4",
                        OpsMediaService.OpsMediaKind.VIDEO, "video/mp4", mp4.length));

        mockMvc.perform(multipart("/api/v1/provider/media").file(file).principal(OpsTestSupport.provider()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.kind").value("VIDEO"))
                .andExpect(jsonPath("$.url").value("https://media.example.com/lesson1.mp4"));
    }
}
