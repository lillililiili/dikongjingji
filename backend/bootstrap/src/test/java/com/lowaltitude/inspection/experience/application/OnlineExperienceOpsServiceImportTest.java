package com.lowaltitude.inspection.experience.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.experience.application.OnlineExperienceOpsService.ExistingItem;
import com.lowaltitude.inspection.experience.application.OnlineExperienceOpsService.ImportItem;
import com.lowaltitude.inspection.experience.application.OnlineExperienceOpsService.Imported;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsError;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.OpsTestSupport;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.core.simple.JdbcClient.MappedQuerySpec;
import org.springframework.jdbc.core.simple.JdbcClient.StatementSpec;

/**
 * 批量导入 05f 线上体验项目：按标题对上已有的就更新，否则新建；只写模板有的列；每个项目记一条 IMPORT。
 * JdbcClient 用 Mockito 代替（同目录别的运营服务测试也不起库），看发出的语句和绑定的值。
 */
class OnlineExperienceOpsServiceImportTest {

    private static final UUID EXISTING = UUID.fromString("d1000000-0000-4000-8000-000000000001");
    private static final UUID PRODUCT = UUID.fromString("c2000000-0000-4000-8000-000000000101");
    private static final OpsActor ACTOR = new OpsActor(OpsTestSupport.OPERATOR_ID, OpsTestSupport.OPERATOR_NAME);

    private final JdbcClient db = mock(JdbcClient.class);
    private final StatementSpec spec = mock(StatementSpec.class);
    @SuppressWarnings("unchecked")
    private final MappedQuerySpec<ExistingItem> lookup = mock(MappedQuerySpec.class);
    private final OnlineExperienceOpsService service = new OnlineExperienceOpsService(db);

    @BeforeEach
    void jdbcChains() {
        when(db.sql(anyString())).thenReturn(spec);
        when(spec.param(anyString(), any())).thenReturn(spec);
        when(spec.query(ExistingItem.class)).thenReturn(lookup);
        when(spec.update()).thenReturn(1);
    }

    @Test
    void unknownTitlesAreInsertedAndKnownTitlesUpdatedWithAnImportRecordEach() {
        when(lookup.optional()).thenReturn(Optional.empty(), Optional.of(new ExistingItem(EXISTING, 2, "COURSE_TRIAL")));

        List<Imported> written = service.importItems(List.of(
                new ImportItem("RECORDED_DEMO", " 无人机巡检演示 ", "三分钟看完", "https://cdn.example.com/demo.jpg", false,
                        null, 10, "DRAFT"),
                new ImportItem("COURSE_TRIAL", "图形化编程课程试听", null, null, true, PRODUCT, 20, "OFFLINE")), "批次 abcd1234",
                ACTOR);

        assertThat(written).hasSize(2);
        assertThat(written.get(0).title()).isEqualTo("无人机巡检演示");
        assertThat(written.get(0).created()).isTrue();
        assertThat(written.get(1)).isEqualTo(new Imported("图形化编程课程试听", EXISTING, false));

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(db, times(6)).sql(sql.capture());
        List<String> statements = sql.getAllValues();
        // 每个项目：按标题锁一行、写一行、记一条。
        assertThat(statements.get(0)).contains("FROM experience_item").contains("title = :title")
                .contains("status <> 'DELETED'").contains("ORDER BY created_at, id LIMIT 1 FOR UPDATE");
        assertThat(statements.get(1)).startsWith("INSERT INTO experience_item(")
                .contains("id,type,title,summary,cover_url,login_required,product_id,sort_order,status")
                .doesNotContain("simulation_template").doesNotContain("trial_minutes").doesNotContain("video_url");
        assertThat(statements.get(2)).contains("INSERT INTO experience_item_change").contains("'IMPORT'");
        assertThat(statements.get(4)).startsWith("UPDATE experience_item SET").contains("version=version+1")
                .contains("WHERE id=:id AND version=:version")
                .doesNotContain("simulation_template").doesNotContain("trial_minutes").doesNotContain("video_url");
        assertThat(statements.get(5)).contains("INSERT INTO experience_item_change");

        verify(spec, times(2)).param("title", "无人机巡检演示");
        verify(spec).param("cover", "https://cdn.example.com/demo.jpg");
        verify(spec).param("summary", "三分钟看完");
        verify(spec).param("login", false);
        verify(spec).param("sort", 10);
        verify(spec).param("status", "DRAFT");
        verify(spec).param("version", 0);
        verify(spec, times(2)).param("title", "图形化编程课程试听");
        verify(spec).param("product", PRODUCT);
        verify(spec, times(2)).param("id", EXISTING);
        verify(spec).param("version", 2);
        verify(spec).param("version", 3);
        verify(spec, times(2)).param("operatorId", OpsTestSupport.OPERATOR_ID);
        verify(spec, times(2)).param("operatorName", OpsTestSupport.OPERATOR_NAME);
        verify(spec, times(4)).update();
    }

    @Test
    @SuppressWarnings("unchecked")
    void onlyAnEligibleCurrentDraftIsDeletedAndAudited() {
        MappedQuerySpec<Integer> versions = mock(MappedQuerySpec.class);
        when(spec.query(Integer.class)).thenReturn(versions);
        when(spec.param(EXISTING)).thenReturn(spec);
        when(spec.params(any(Object[].class))).thenReturn(spec);
        when(versions.optional()).thenReturn(Optional.empty(), Optional.of(3));
        assertThat(((OpsException) catchThrowable(() -> service.deleteDraft(EXISTING, 3, ACTOR))).error())
                .isEqualTo(VenueOpsError.NOT_FOUND);
        assertThat(((OpsException) catchThrowable(() -> service.deleteDraft(EXISTING, 2, ACTOR))).error())
                .isEqualTo(VenueOpsError.VERSION_CONFLICT);
        verify(spec, never()).update();

        when(spec.update()).thenReturn(0, 1, 1);
        assertThat(((OpsException) catchThrowable(() -> service.deleteDraft(EXISTING, 3, ACTOR))).error())
                .isEqualTo(VenueOpsError.DRAFT_NOT_DELETABLE);
        service.deleteDraft(EXISTING, 3, ACTOR);
        verify(spec).params(EXISTING, 4, ACTOR.accountId(), ACTOR.displayName());
        verify(spec, times(3)).update();
    }

    @Test
    void anExistingItemKeepsItsTypeAndAVersionRaceIsReported() {
        when(lookup.optional()).thenReturn(Optional.of(new ExistingItem(EXISTING, 2, "COURSE_TRIAL")));

        Throwable retyped = catchThrowable(() -> service.importItems(List.of(
                new ImportItem("RECORDED_DEMO", "图形化编程课程试听", null, null, true, null, 0, "DRAFT")), "批次", ACTOR));
        assertThat(retyped).isInstanceOf(OpsException.class);
        assertThat(((OpsException) retyped).error()).isEqualTo(VenueOpsError.STATUS_CONFLICT);
        verify(spec, never()).update();

        when(spec.update()).thenReturn(0);
        Throwable raced = catchThrowable(() -> service.importItems(List.of(
                new ImportItem("COURSE_TRIAL", "图形化编程课程试听", null, null, true, null, 0, "DRAFT")), "批次", ACTOR));
        assertThat(raced).isInstanceOf(OpsException.class);
        assertThat(((OpsException) raced).error()).isEqualTo(VenueOpsError.VERSION_CONFLICT);
    }

    @Test
    void retiredSoftwareAndRecordingsWithoutMediaCannotBePublishedByImport() {
        Throwable retired = catchThrowable(() -> service.importItems(List.of(
                new ImportItem("SOFTWARE_TRIAL", "旧软件", "说明", null, true, null, 1, "DRAFT")), "批次", ACTOR));
        assertThat(((OpsException) retired).error()).isEqualTo(VenueOpsError.SOFTWARE_TRIAL_RETIRED);
        when(lookup.optional()).thenReturn(Optional.empty());
        Throwable incomplete = catchThrowable(() -> service.importItems(List.of(
                new ImportItem("RECORDED_DEMO", "演示", "说明", "https://cdn.example.com/a.jpg", false,
                        PRODUCT, 1, "PUBLISHED")), "批次", ACTOR));
        assertThat(((OpsException) incomplete).error()).isEqualTo(VenueOpsError.PUBLISH_INCOMPLETE);
        verify(spec, never()).update();
    }

    @Test
    void inputsAreCheckedBeforeAnythingIsWritten() {
        for (ImportItem bad : List.of(
                new ImportItem("SIMULATION", "旧项目", null, null, true, null, 0, "DRAFT"),
                new ImportItem("GAME", "标题", null, null, true, null, 0, "DRAFT"),
                new ImportItem("COURSE_TRIAL", " ", null, null, true, null, 0, "DRAFT"),
                new ImportItem("COURSE_TRIAL", "标题", null, "http://cdn.example.com/a.jpg", true, null, 0, "DRAFT"),
                new ImportItem("COURSE_TRIAL", "标题", null, null, true, null, -1, "DRAFT"),
                new ImportItem("COURSE_TRIAL", "标题", null, null, true, null, 0, "DELETED"))) {
            assertThat(catchThrowable(() -> service.importItems(List.of(bad), "批次", ACTOR))).as(bad.toString())
                    .isInstanceOf(IllegalArgumentException.class);
        }
        assertThat(catchThrowable(() -> service.importItems(List.of(), "批次", null)))
                .isInstanceOf(IllegalArgumentException.class);
        verify(db, never()).sql(anyString());
    }
}
