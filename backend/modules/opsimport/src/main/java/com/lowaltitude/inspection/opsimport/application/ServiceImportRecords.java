package com.lowaltitude.inspection.opsimport.application;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.lowaltitude.inspection.opsimport.application.ImportTables.Row;
import com.lowaltitude.inspection.opsimport.application.OpsImportPorts.Organization;

/**
 * 批量导入 SERVICES 类（模板 06–06i）：巡检服务商资料、巡检服务及其城市、作业方式、详情条目、预约可选项目交给巡检模块写；
 * 航拍、测绘、设备维护、技术支持服务及其城市、详情条目交给专业服务模块写。服务 ID 由编号对照表定（第二次导入同一个
 * service_ref 是更新）；服务商资料按机构对上。城市、作业方式、条目跟着服务整份替换；detailItems、bookingItems、items 为
 * null 表示这一批没带那张表，原有的不动。
 */
public final class ServiceImportRecords {

    private ServiceImportRecords() {
    }

    public record Batch(List<ProviderProfile> providerProfiles, List<InspectionService> inspectionServices,
                        List<ProService> proServices) {
    }

    /** 服务商资料：没有这一行时建一行在用的；有了就更新三列。 */
    public record ProviderProfile(UUID organizationId, String organizationCode, String logoUrl,
                                  String certificationLabel, String teamDescription) {
    }

    public record InspectionService(UUID serviceId, String reference, UUID providerId, String serviceNo, String title,
                                    String categoryCode, String summary, String coverUrl, String cityCode,
                                    String priceMode, Long startingAmountMinor, String unitCode, String unitLabel,
                                    String priceNote, String availability, String primaryAction,
                                    String cancellationNote, boolean includesReport, String status,
                                    List<ServiceCity> cities, List<String> methodCodes, List<DetailItem> detailItems,
                                    List<BookingItem> bookingItems) {
    }

    public record ServiceCity(String cityCode, double centerLongitude, double centerLatitude) {
    }

    public record DetailItem(String sectionType, String itemCode, String title, String description, String imageUrl,
                             int displayOrder) {
    }

    public record BookingItem(String itemCode, String itemLabel, String description, int displayOrder) {
    }

    public record ProService(UUID serviceId, String reference, UUID providerId, String type, String categoryCode,
                             String title, String summary, String priceMode, Long priceAmountMinor, String priceUnit,
                             String priceNote, String coverUrl, int sortOrder, String status, List<String> cityCodes,
                             List<ProServiceItem> items) {
    }

    public record ProServiceItem(String kind, String code, String label, String detail, int sortOrder) {
    }

    static Batch assemble(ImportValidator.Result result, ImportIds ids) {
        ImportTables tables = result.tables();
        Map<String, Organization> organizations = result.organizations();
        List<ProviderProfile> profiles = tables.rows(ImportTemplates.PROVIDER_PROFILES).stream()
                .map(row -> new ProviderProfile(organizations.get(row.get("provider_organization_code")).id(),
                        row.get("provider_organization_code"), ImportRows.blankToNull(row.get("logo_url")),
                        ImportRows.blankToNull(row.get("certification_label")),
                        ImportRows.blankToNull(row.get("team_description"))))
                .toList();

        List<Row> inspections = tables.rows(ImportTemplates.INSPECTION_SERVICES);
        Map<String, UUID> inspectionIds = ids.resolve(OpsImportRefKind.INSPECTION_SERVICE,
                inspections.stream().map(row -> row.get("service_ref")).toList());
        Map<String, List<Row>> cities = ImportRows.group(tables.rows(ImportTemplates.INSPECTION_CITIES), "service_ref");
        Map<String, List<Row>> methods = ImportRows.group(tables.rows(ImportTemplates.INSPECTION_METHODS), "service_ref");
        Map<String, List<Row>> details = ImportRows.group(tables.rows(ImportTemplates.INSPECTION_DETAIL_ITEMS),
                "service_ref");
        Map<String, List<Row>> bookings = ImportRows.group(tables.rows(ImportTemplates.INSPECTION_BOOKING_ITEMS),
                "service_ref");
        boolean detailsGiven = tables.has(ImportTemplates.INSPECTION_DETAIL_ITEMS);
        boolean bookingsGiven = tables.has(ImportTemplates.INSPECTION_BOOKING_ITEMS);
        List<InspectionService> inspectionRecords = new ArrayList<>();
        for (Row row : inspections) {
            String ref = row.get("service_ref");
            inspectionRecords.add(new InspectionService(inspectionIds.get(ref), ref,
                    organizations.get(row.get("provider_organization_code")).id(),
                    ImportRows.blankToNull(row.get("service_no")), row.get("title"), row.get("category_code"),
                    ImportRows.blankToNull(row.get("summary")), ImportRows.blankToNull(row.get("cover_url")),
                    row.get("city_code"), row.get("price_mode"), row.amount("starting_amount_minor"),
                    ImportRows.blankToNull(row.get("unit_code")), ImportRows.blankToNull(row.get("unit_label")),
                    ImportRows.blankToNull(row.get("price_note")), row.get("availability"), row.get("primary_action"),
                    ImportRows.blankToNull(row.get("cancellation_note")), row.bool("includes_report"),
                    row.get("status"),
                    cities.getOrDefault(ref, List.of()).stream()
                            .map(city -> new ServiceCity(city.get("city_code"),
                                    Double.parseDouble(city.get("center_longitude")),
                                    Double.parseDouble(city.get("center_latitude"))))
                            .toList(),
                    methods.getOrDefault(ref, List.of()).stream().map(method -> method.get("method_code")).toList(),
                    detailsGiven ? details.getOrDefault(ref, List.of()).stream()
                            .map(item -> new DetailItem(item.get("section_type"), item.get("item_code"),
                                    item.get("title"), ImportRows.blankToNull(item.get("description")),
                                    ImportRows.blankToNull(item.get("image_url")), item.sortOrder("display_order")))
                            .toList() : null,
                    bookingsGiven ? bookings.getOrDefault(ref, List.of()).stream()
                            .map(item -> new BookingItem(item.get("item_code"), item.get("item_label"),
                                    ImportRows.blankToNull(item.get("description")), item.sortOrder("display_order")))
                            .toList() : null));
        }

        List<Row> pro = tables.rows(ImportTemplates.PRO_SERVICES);
        Map<String, UUID> proIds = ids.resolve(OpsImportRefKind.PRO_SERVICE,
                pro.stream().map(row -> row.get("service_ref")).toList());
        Map<String, List<Row>> proCities = ImportRows.group(tables.rows(ImportTemplates.PRO_SERVICE_CITIES), "service_ref");
        Map<String, List<Row>> proItems = ImportRows.group(tables.rows(ImportTemplates.PRO_SERVICE_ITEMS), "service_ref");
        boolean itemsGiven = tables.has(ImportTemplates.PRO_SERVICE_ITEMS);
        List<ProService> proRecords = new ArrayList<>();
        for (Row row : pro) {
            String ref = row.get("service_ref");
            proRecords.add(new ProService(proIds.get(ref), ref,
                    organizations.get(row.get("provider_organization_code")).id(), row.get("type"),
                    row.get("category_code"), row.get("title"), row.get("summary"), row.get("price_mode"),
                    row.amount("price_amount_minor"), ImportRows.blankToNull(row.get("price_unit")),
                    ImportRows.blankToNull(row.get("price_note")), ImportRows.blankToNull(row.get("cover_url")),
                    row.sortOrder("sort_order"), row.get("status"),
                    proCities.getOrDefault(ref, List.of()).stream().map(city -> city.get("city_code")).toList(),
                    itemsGiven ? proItems.getOrDefault(ref, List.of()).stream()
                            .map(item -> new ProServiceItem(item.get("kind"), ImportRows.blankToNull(item.get("code")),
                                    item.get("label"), ImportRows.blankToNull(item.get("detail")),
                                    item.sortOrder("sort_order")))
                            .toList() : null));
        }
        return new Batch(profiles, inspectionRecords, proRecords);
    }
}
