package com.lowaltitude.inspection.opsimport.application;

import java.util.List;

import com.lowaltitude.inspection.activity.application.ops.ActivityImport;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsService;
import com.lowaltitude.inspection.activity.application.ops.ActivityOpsViews;
import org.springframework.stereotype.Component;

/**
 * 批量导入 ACTIVITIES 类的写入器：把导入工具装好的记录（模板 04、04b）映射成活动模块自己的导入记录，交给
 * {@link ActivityOpsService#importActivities} 在导入的事务里写；每个活动回一条 ACTIVITY 类的写入结果（场次没有编号，不回）。
 */
@Component
public class ActivityImportWriter {

    private final ActivityOpsService activities;

    public ActivityImportWriter(ActivityOpsService activities) {
        this.activities = activities;
    }

    public List<OpsImportPorts.Written> write(ActivityImportRecords.Batch batch, String batchLabel,
                                              OpsImportPorts.Actor actor) {
        List<ActivityImport.Written> written = activities.importActivities(
                batch.activities().stream().map(ActivityImportWriter::activity).toList(), batchLabel,
                new ActivityOpsViews.Operator(actor.accountId(), actor.displayName()));
        return written.stream()
                .map(item -> new OpsImportPorts.Written(OpsImportRefKind.ACTIVITY, item.reference(),
                        item.activityId(), item.created()))
                .toList();
    }

    static ActivityImport.Activity activity(ActivityImportRecords.Activity record) {
        return new ActivityImport.Activity(record.activityId(), record.reference(), record.organizerId(),
                record.coOrganizerId(), record.type(), record.title(), record.subtitle(), record.coverUrl(),
                record.cityCode(), record.venueName(), record.venueAddress(), record.venueLongitude(),
                record.venueLatitude(), record.scheduleNote(), record.priceMode(), record.priceAmountMinor(),
                record.minAge(), record.maxAge(), record.eligibilityNote(), record.seatNote(), record.refundNote(),
                record.status(),
                record.sessions().stream().map(session -> new ActivityImport.Session(session.label(),
                        session.startsAt(), session.endsAt(), session.checkInOpensAt(), session.enrollmentClosesAt(),
                        session.capacity(), session.status())).toList());
    }
}
