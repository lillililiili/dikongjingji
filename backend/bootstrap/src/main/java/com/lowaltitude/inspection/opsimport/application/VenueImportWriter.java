package com.lowaltitude.inspection.opsimport.application;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.TreeSet;
import java.util.UUID;

import com.lowaltitude.inspection.experience.application.OnlineExperienceOpsService;
import com.lowaltitude.inspection.experience.application.ops.VenueImport;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsError;
import com.lowaltitude.inspection.experience.application.ops.VenueOpsService;
import com.lowaltitude.inspection.ops.CatalogReferenceGuard;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 批量导入 VENUES 类的写入器：把导入工具装好的记录交给体验模块的场馆导入（场馆、须知、项目、场次、设备）和启动模块的
 * 线上体验项目导入，在导入的事务里写。每个场馆回一条 VENUE（reference 是 venue_ref）、每个项目一条 VENUE_PROJECT
 * （project_ref）、每个线上体验项目一条 EXPERIENCE_ITEM（reference 用标题）。
 */
@Component
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class VenueImportWriter {

    private final VenueOpsService venues;
    private final OnlineExperienceOpsService experiences;

    private final CatalogReferenceGuard references;

    public VenueImportWriter(VenueOpsService venues, OnlineExperienceOpsService experiences, CatalogReferenceGuard references) {
        this.venues = venues;
        this.experiences = experiences;
        this.references = references;
    }

    public List<OpsImportPorts.Written> write(VenueImportRecords.Batch batch, String batchLabel, OpsImportPorts.Actor actor) {
        // 和商品删除互斥。设备和线上体验可引用同一商品，每个商品只锁一次。
        var productIds = new TreeSet<UUID>();
        for (var venue : batch.venues()) {
            if (venue.devices() != null) venue.devices().stream().map(VenueImportRecords.Device::productId)
                    .filter(Objects::nonNull).forEach(productIds::add);
        }
        batch.experienceItems().stream().map(VenueImportRecords.ExperienceItem::productId)
                .filter(Objects::nonNull).forEach(productIds::add);
        for (UUID id : productIds) {
            if (!references.allowsReference("PRODUCT", id)) throw new OpsException(VenueOpsError.PRODUCT_UNKNOWN);
        }
        List<OpsImportPorts.Written> written = new ArrayList<>();
        for (VenueImport.Written item : venues.importVenues(batch.venues().stream().map(VenueImportWriter::venue).toList(),
                batchLabel, new VenueOpsService.Operator(actor.accountId(), actor.displayName()))) {
            written.add(new OpsImportPorts.Written(switch (item.kind()) {
                case VENUE -> OpsImportRefKind.VENUE;
                case PROJECT -> OpsImportRefKind.VENUE_PROJECT;
            }, item.reference(), item.targetId(), item.created()));
        }
        for (OnlineExperienceOpsService.Imported item : experiences.importItems(batch.experienceItems().stream()
                .map(record -> new OnlineExperienceOpsService.ImportItem(record.type(), record.title(), record.summary(),
                        record.coverUrl(), record.loginRequired(), record.productId(), record.sortOrder(),
                        record.status()))
                .toList(), batchLabel, new OpsActor(actor.accountId(), actor.displayName()))) {
            written.add(new OpsImportPorts.Written(OpsImportRefKind.EXPERIENCE_ITEM, item.title(), item.id(),
                    item.created()));
        }
        return written;
    }

    static VenueImport.Venue venue(VenueImportRecords.Venue record) {
        return new VenueImport.Venue(record.venueId(), record.reference(), record.operatorId(), record.name(),
                record.coverUrl(), record.cityCode(), record.address(), record.longitude(), record.latitude(),
                record.phone(), record.openingNote(), record.sortOrder(), record.status(),
                record.infoItems() == null ? null : record.infoItems().stream()
                        .map(item -> new VenueImport.InfoItem(item.label(), item.content(), item.sortOrder())).toList(),
                record.projects().stream().map(project -> new VenueImport.Project(project.projectId(),
                        project.reference(), project.name(), project.durationMinutes(), project.minAge(),
                        project.capacity(), project.limitNote(), project.priceAmountMinor(), project.sortOrder(),
                        project.status(),
                        project.sessions() == null ? null : project.sessions().stream()
                                .map(session -> new VenueImport.Session(session.startsAt(), session.endsAt(),
                                        session.capacity(), session.status()))
                                .toList()))
                        .toList(),
                record.devices() == null ? null : record.devices().stream()
                        .map(device -> new VenueImport.Device(device.category(), device.name(), device.summary(),
                                device.imageUrl(), device.trialMode(), device.productId(), device.sortOrder(),
                                device.status()))
                        .toList());
    }
}
