package com.lowaltitude.inspection.opsimport.application;

import java.util.ArrayList;
import java.util.List;

import com.lowaltitude.inspection.application.catalog.InspectionCatalogImport;
import com.lowaltitude.inspection.application.catalog.InspectionCatalogOpsService;
import com.lowaltitude.inspection.application.provider.InspectionProviderProfiles;
import com.lowaltitude.inspection.proservice.application.ProServiceImport;
import com.lowaltitude.inspection.proservice.application.ProServiceOpsService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 批量导入 SERVICES 类的写入器：把导入工具装好的记录交给巡检模块（服务商资料、巡检服务）和专业服务模块（四类专业服务）
 * 的导入服务，在导入的事务里写；各模块在自己的服务里写自己的表。返回每个对象是新建还是更新：服务商资料按机构编码，
 * 服务按 service_ref。
 */
@Component
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class ServiceImportWriter {

    private final InspectionProviderProfiles providerProfiles;
    private final InspectionCatalogOpsService inspectionCatalog;
    private final ProServiceOpsService proServices;

    public ServiceImportWriter(InspectionProviderProfiles providerProfiles, InspectionCatalogOpsService inspectionCatalog,
                               ProServiceOpsService proServices) {
        this.providerProfiles = providerProfiles;
        this.inspectionCatalog = inspectionCatalog;
        this.proServices = proServices;
    }

    public List<OpsImportPorts.Written> write(ServiceImportRecords.Batch batch, String batchLabel, OpsImportPorts.Actor actor) {
        List<OpsImportPorts.Written> written = new ArrayList<>();
        providerProfiles.importProfiles(batch.providerProfiles().stream().map(ServiceImportWriter::profile).toList())
                .forEach(item -> written.add(inspectionWritten(item)));
        inspectionCatalog.importServices(batch.inspectionServices().stream().map(ServiceImportWriter::inspection).toList(),
                        batchLabel, actor.accountId(), actor.displayName())
                .forEach(item -> written.add(inspectionWritten(item)));
        proServices.importServices(batch.proServices().stream().map(ServiceImportWriter::proService).toList(),
                        batchLabel, actor.accountId(), actor.displayName())
                .forEach(item -> written.add(new OpsImportPorts.Written(OpsImportRefKind.PRO_SERVICE, item.reference(),
                        item.targetId(), item.created())));
        return written;
    }

    private static OpsImportPorts.Written inspectionWritten(InspectionCatalogImport.Written item) {
        return new OpsImportPorts.Written(switch (item.kind()) {
            case PROVIDER_PROFILE -> OpsImportRefKind.PROVIDER_PROFILE;
            case SERVICE -> OpsImportRefKind.INSPECTION_SERVICE;
        }, item.reference(), item.targetId(), item.created());
    }

    static InspectionCatalogImport.ProviderProfile profile(ServiceImportRecords.ProviderProfile record) {
        return new InspectionCatalogImport.ProviderProfile(record.organizationId(), record.organizationCode(),
                record.logoUrl(), record.certificationLabel(), record.teamDescription());
    }

    static InspectionCatalogImport.Service inspection(ServiceImportRecords.InspectionService record) {
        return new InspectionCatalogImport.Service(record.serviceId(), record.reference(), record.providerId(),
                record.serviceNo(), record.title(), record.categoryCode(), record.summary(), record.coverUrl(),
                record.cityCode(), record.priceMode(), record.startingAmountMinor(), record.unitCode(),
                record.unitLabel(), record.priceNote(), record.availability(), record.primaryAction(),
                record.cancellationNote(), record.includesReport(), record.status(),
                record.cities().stream().map(city -> new InspectionCatalogImport.ServiceCity(city.cityCode(),
                        city.centerLongitude(), city.centerLatitude())).toList(),
                record.methodCodes(),
                record.detailItems() == null ? null : record.detailItems().stream()
                        .map(item -> new InspectionCatalogImport.DetailItem(item.sectionType(), item.itemCode(),
                                item.title(), item.description(), item.imageUrl(), item.displayOrder()))
                        .toList(),
                record.bookingItems() == null ? null : record.bookingItems().stream()
                        .map(item -> new InspectionCatalogImport.BookingItem(item.itemCode(), item.itemLabel(),
                                item.description(), item.displayOrder()))
                        .toList());
    }

    static ProServiceImport.Service proService(ServiceImportRecords.ProService record) {
        return new ProServiceImport.Service(record.serviceId(), record.reference(), record.providerId(), record.type(),
                record.categoryCode(), record.title(), record.summary(), record.priceMode(), record.priceAmountMinor(),
                record.priceUnit(), record.priceNote(), record.coverUrl(), record.sortOrder(), record.status(),
                record.cityCodes(),
                record.items() == null ? null : record.items().stream()
                        .map(item -> new ProServiceImport.Item(item.kind(), item.code(), item.label(), item.detail(),
                                item.sortOrder()))
                        .toList());
    }
}
