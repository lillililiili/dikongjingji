package com.lowaltitude.inspection.opsimport.application;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.opsimport.application.ImportTables.Row;
import com.lowaltitude.inspection.opsimport.application.OpsImportPorts.Organization;

/**
 * 批量导入 ACTIVITIES 类交给活动模块写的活动和场次（模板 04、04b）。校验在导入工具里做完，这里只是按模板列原样装起来；
 * 活动 ID 由编号对照表定（第二次导入同一个 activity_ref 是更新）。场次没有编号：这一批给出的场次整份替换该活动原有的
 * 场次，怎么对上原有场次（按开始时间）由活动模块定，有报名的场次不得删。时间列按北京时间解析。
 */
public final class ActivityImportRecords {

    static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");

    private ActivityImportRecords() {
    }

    public record Batch(List<Activity> activities) {
    }

    public record Activity(UUID activityId, String reference, UUID organizerId, UUID coOrganizerId, String type,
                           String title, String subtitle, String coverUrl, String cityCode, String venueName,
                           String venueAddress, Double venueLongitude, Double venueLatitude, String scheduleNote,
                           String priceMode, Long priceAmountMinor, Integer minAge, Integer maxAge,
                           String eligibilityNote, String seatNote, String refundNote, String status,
                           List<Session> sessions) {
    }

    public record Session(String label, OffsetDateTime startsAt, OffsetDateTime endsAt, OffsetDateTime checkInOpensAt,
                          OffsetDateTime enrollmentClosesAt, int capacity, String status) {
    }

    static Batch assemble(ImportValidator.Result result, ImportIds ids) {
        ImportTables tables = result.tables();
        List<Row> activities = tables.rows(ImportTemplates.ACTIVITIES);
        Map<String, UUID> activityIds = ids.resolve(OpsImportRefKind.ACTIVITY,
                activities.stream().map(row -> row.get("activity_ref")).toList());
        Map<String, List<Row>> sessionsByActivity = ImportRows.group(tables.rows(ImportTemplates.ACTIVITY_SESSIONS),
                "activity_ref");
        Map<String, Organization> organizations = result.organizations();
        List<Activity> records = new ArrayList<>();
        for (Row row : activities) {
            String ref = row.get("activity_ref");
            List<Session> sessions = sessionsByActivity.getOrDefault(ref, List.of()).stream()
                    .map(session -> new Session(ImportRows.blankToNull(session.get("label")),
                            dateTime(session, "starts_at"), dateTime(session, "ends_at"),
                            dateTime(session, "check_in_opens_at"), dateTime(session, "enrollment_closes_at"),
                            session.integer("capacity"), session.get("status")))
                    .toList();
            records.add(new Activity(activityIds.get(ref), ref,
                    organizations.get(row.get("organizer_organization_code")).id(),
                    row.has("co_organizer_organization_code")
                            ? organizations.get(row.get("co_organizer_organization_code")).id() : null,
                    row.get("type"), row.get("title"), ImportRows.blankToNull(row.get("subtitle")),
                    ImportRows.blankToNull(row.get("cover_url")), row.get("city_code"), row.get("venue_name"),
                    row.get("venue_address"), ImportRows.decimal(row, "venue_longitude"),
                    ImportRows.decimal(row, "venue_latitude"), ImportRows.blankToNull(row.get("schedule_note")),
                    row.get("price_mode"), row.amount("price_amount_minor"), row.integer("min_age"),
                    row.integer("max_age"), ImportRows.blankToNull(row.get("eligibility_note")),
                    ImportRows.blankToNull(row.get("seat_note")), ImportRows.blankToNull(row.get("refund_note")),
                    row.get("status"), sessions));
        }
        return new Batch(records);
    }

    static OffsetDateTime dateTime(Row row, String column) {
        return row.has(column)
                ? LocalDateTime.parse(row.get(column), ImportTemplates.DATE_TIME).atZone(BEIJING).toOffsetDateTime()
                : null;
    }
}
