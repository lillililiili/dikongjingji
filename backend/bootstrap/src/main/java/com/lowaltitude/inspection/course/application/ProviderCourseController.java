package com.lowaltitude.inspection.course.application;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.course.application.OpsCourseController.CourseRequest;
import com.lowaltitude.inspection.course.application.OpsCourseController.CreateRequest;
import com.lowaltitude.inspection.course.application.OpsCourseController.OutlineRequest;
import com.lowaltitude.inspection.course.application.OpsCourseController.VersionRequest;
import com.lowaltitude.inspection.course.application.ops.CourseOpsService;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.ChapterDraft;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.CreateCommand;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.LessonDraft;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.OpsCoursePageView;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.OpsCourseView;
import com.lowaltitude.inspection.course.application.ops.CourseOpsViews.Operator;
import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.ProviderActor;
import com.lowaltitude.inspection.ops.common.OpsChangeView;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 机构工作台“课程管理”（契约 contracts/openapi-provider-supply.yaml 1.0.0）：
 * 仅限本机构（organization_id == token.organizationId）名下线上录播课及章节视频、线下班及上下架管理。
 */
@RestController
public final class ProviderCourseController {

    private static final String COURSES = "/api/v1/provider/courses";
    private static final String COURSE = COURSES + "/{courseId}";

    private final CourseOpsService service;
    private final OpsActors actors;

    public ProviderCourseController(CourseOpsService service, OpsActors actors) {
        this.service = service;
        this.actors = actors;
    }

    @GetMapping(COURSES)
    public OpsCoursePageView courses(
            Authentication authentication,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String mode,
            @RequestParam(required = false) String topic,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        ProviderActor actor = actors.provider(authentication);
        return service.coursesForOrg(actor.organizationId(), keyword, mode, topic, status, page, size);
    }

    @PostMapping(COURSES)
    public ResponseEntity<OpsCourseView> create(Authentication authentication, @RequestBody CreateRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return ResponseEntity.status(201).body(service.createForOrg(actor.organizationId(),
                new CreateCommand(request.mode(), request.topic(), request.title(), actor.organizationId(),
                        request.activityId(), null),
                operator(actor)));
    }

    @GetMapping(COURSE)
    public OpsCourseView course(Authentication authentication, @PathVariable UUID courseId) {
        ProviderActor actor = actors.provider(authentication);
        return service.courseForOrg(actor.organizationId(), courseId);
    }

    @PutMapping(COURSE)
    public OpsCourseView update(Authentication authentication, @PathVariable UUID courseId,
                                @RequestBody CourseRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.updateForOrg(actor.organizationId(), courseId, request.draft(), request.version(),
                operator(actor));
    }

    @DeleteMapping(COURSE)
    public ResponseEntity<Void> deleteDraft(Authentication authentication, @PathVariable UUID courseId,
                                            @RequestParam int version) {
        ProviderActor actor = actors.provider(authentication);
        service.deleteDraftForOrg(actor.organizationId(), courseId, version, operator(actor));
        return ResponseEntity.noContent().build();
    }

    @PutMapping(COURSE + "/outline")
    public OpsCourseView outline(Authentication authentication, @PathVariable UUID courseId,
                                 @RequestBody OutlineRequest request) {
        ProviderActor actor = actors.provider(authentication);
        List<ChapterDraft> chapters = request.chapters() == null ? null : request.chapters().stream()
                .map(chapter -> chapter == null ? null : new ChapterDraft(chapter.chapterId(), chapter.title(),
                        chapter.lessons() == null ? null : chapter.lessons().stream()
                                .map(lesson -> lesson == null ? null : new LessonDraft(lesson.lessonId(), lesson.title(),
                                        lesson.durationSeconds(), lesson.trial(), lesson.videoUrl()))
                                .toList()))
                .toList();
        return service.outlineForOrg(actor.organizationId(), courseId, request.version(), chapters, operator(actor));
    }

    @PostMapping(COURSE + "/list")
    public OpsCourseView list(Authentication authentication, @PathVariable UUID courseId,
                              @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.listForOrg(actor.organizationId(), courseId, request.version(), operator(actor));
    }

    @PostMapping(COURSE + "/unlist")
    public OpsCourseView unlist(Authentication authentication, @PathVariable UUID courseId,
                                @RequestBody VersionRequest request) {
        ProviderActor actor = actors.provider(authentication);
        return service.unlistForOrg(actor.organizationId(), courseId, request.version(), operator(actor));
    }

    @GetMapping(COURSE + "/changes")
    public List<OpsChangeView> changes(Authentication authentication, @PathVariable UUID courseId) {
        ProviderActor actor = actors.provider(authentication);
        return service.changesForOrg(actor.organizationId(), courseId);
    }

    private static Operator operator(ProviderActor actor) {
        return new Operator(actor.accountId(), actor.displayName());
    }
}
