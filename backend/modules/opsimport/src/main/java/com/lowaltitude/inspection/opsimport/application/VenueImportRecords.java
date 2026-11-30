package com.lowaltitude.inspection.opsimport.application;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.opsimport.application.ImportTables.Row;
import com.lowaltitude.inspection.opsimport.application.OpsImportPorts.Organization;

/**
 * 批量导入 VENUES 类交给体验模块写的场馆、须知、可预约项目和场次、馆内设备、线上体验项目（模板 05–05f）。
 * 场馆、项目的 ID 由编号对照表定（第二次导入同一编号是更新）；须知、设备跟着场馆整份替换，场次跟着项目整份替换
 * （有预约的场次不得删，由体验模块定怎么对）；infoItems、devices、sessions 为 null 表示这一批没带那张表，原有的不动。
 * 线上体验项目没有编号，按标题对上已有的（同标题是更新），由体验模块定。
 */
public final class VenueImportRecords {

    private VenueImportRecords() {
    }

    public record Batch(List<Venue> venues, List<ExperienceItem> experienceItems) {
    }

    public record Venue(UUID venueId, String reference, UUID operatorId, String name, String coverUrl, String cityCode,
                        String address, Double longitude, Double latitude, String phone, String openingNote,
                        int sortOrder, String status, List<InfoItem> infoItems, List<Project> projects,
                        List<Device> devices) {
    }

    public record InfoItem(String label, String content, int sortOrder) {
    }

    public record Project(UUID projectId, String reference, String name, int durationMinutes, Integer minAge,
                          int capacity, String limitNote, long priceAmountMinor, int sortOrder, String status,
                          List<Session> sessions) {
    }

    public record Session(OffsetDateTime startsAt, OffsetDateTime endsAt, int capacity, String status) {
    }

    /** productId 是库里商品的 ID（填的是商品编号时已经换成 ID），可为空。 */
    public record Device(String category, String name, String summary, String imageUrl, String trialMode,
                         UUID productId, int sortOrder, String status) {
    }

    public record ExperienceItem(String type, String title, String summary, String coverUrl, boolean loginRequired,
                                 UUID productId, int sortOrder, String status) {
    }

    static Batch assemble(ImportValidator.Result result, ImportIds ids) {
        ImportTables tables = result.tables();
        List<Row> venues = tables.rows(ImportTemplates.VENUES);
        List<Row> projects = tables.rows(ImportTemplates.VENUE_PROJECTS);
        Map<String, UUID> venueIds = ids.resolve(OpsImportRefKind.VENUE,
                venues.stream().map(row -> row.get("venue_ref")).toList());
        Map<String, UUID> projectIds = ids.resolve(OpsImportRefKind.VENUE_PROJECT,
                projects.stream().map(row -> row.get("project_ref")).toList());
        Map<String, List<Row>> infoByVenue = ImportRows.group(tables.rows(ImportTemplates.VENUE_INFO), "venue_ref");
        Map<String, List<Row>> projectsByVenue = ImportRows.group(projects, "venue_ref");
        Map<String, List<Row>> sessionsByProject = ImportRows.group(tables.rows(ImportTemplates.VENUE_SESSIONS),
                "project_ref");
        Map<String, List<Row>> devicesByVenue = ImportRows.group(tables.rows(ImportTemplates.VENUE_DEVICES),
                "venue_ref");
        boolean infoGiven = tables.has(ImportTemplates.VENUE_INFO);
        boolean sessionsGiven = tables.has(ImportTemplates.VENUE_SESSIONS);
        boolean devicesGiven = tables.has(ImportTemplates.VENUE_DEVICES);
        Map<String, Organization> organizations = result.organizations();

        List<Venue> records = new ArrayList<>();
        for (Row venue : venues) {
            String ref = venue.get("venue_ref");
            List<Project> projectRecords = projectsByVenue.getOrDefault(ref, List.of()).stream()
                    .map(project -> new Project(projectIds.get(project.get("project_ref")), project.get("project_ref"),
                            project.get("name"), project.integer("duration_minutes"), project.integer("min_age"),
                            project.integer("capacity"), ImportRows.blankToNull(project.get("limit_note")),
                            project.amount("price_amount_minor"), project.sortOrder("sort_order"),
                            project.get("status"),
                            sessionsGiven ? sessionsByProject.getOrDefault(project.get("project_ref"), List.of())
                                    .stream()
                                    .map(session -> new Session(ActivityImportRecords.dateTime(session, "starts_at"),
                                            ActivityImportRecords.dateTime(session, "ends_at"),
                                            session.integer("capacity"), session.get("status")))
                                    .toList() : null))
                    .toList();
            records.add(new Venue(venueIds.get(ref), ref, organizations.get(venue.get("operator_organization_code")).id(),
                    venue.get("name"), ImportRows.blankToNull(venue.get("cover_url")), venue.get("city_code"),
                    venue.get("address"), ImportRows.decimal(venue, "longitude"), ImportRows.decimal(venue, "latitude"),
                    ImportRows.blankToNull(venue.get("phone")), ImportRows.blankToNull(venue.get("opening_note")),
                    venue.sortOrder("sort_order"), venue.get("status"),
                    infoGiven ? infoByVenue.getOrDefault(ref, List.of()).stream()
                            .map(item -> new InfoItem(item.get("label"), item.get("content"), item.sortOrder("sort_order")))
                            .toList() : null,
                    projectRecords,
                    devicesGiven ? devicesByVenue.getOrDefault(ref, List.of()).stream()
                            .map(device -> new Device(device.get("category"), device.get("name"),
                                    ImportRows.blankToNull(device.get("summary")),
                                    ImportRows.blankToNull(device.get("image_url")), device.get("trial_mode"),
                                    product(ids, device), device.sortOrder("sort_order"), device.get("status")))
                            .toList() : null));
        }
        List<ExperienceItem> experiences = tables.rows(ImportTemplates.EXPERIENCE_ITEMS).stream()
                .map(item -> new ExperienceItem(item.get("type"), item.get("title"),
                        ImportRows.blankToNull(item.get("summary")), ImportRows.blankToNull(item.get("cover_url")),
                        item.bool("login_required"), product(ids, item), item.sortOrder("sort_order"),
                        item.get("status")))
                .toList();
        return new Batch(records, experiences);
    }

    private static UUID product(ImportIds ids, Row row) {
        if (!row.has("product_ref")) {
            return null;
        }
        return ids.existing(OpsImportRefKind.PRODUCT, row.get("product_ref"))
                .orElseThrow(() -> new OpsImportException(OpsImportException.Error.HAS_ISSUES));
    }
}
