package com.lowaltitude.inspection.opsimport.application;

import java.util.List;

import com.lowaltitude.inspection.content.application.ops.ContentImport;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews;
import org.springframework.stereotype.Component;

/**
 * 批量导入 CONTENT 类的写入器：把导入工具装好的记录（模板 07–07f）换成内容模块自己的导入记录，交给
 * ContentOpsService.importContent 在导入的事务里写，再把写好的图文、视频（ARTICLE）和专题（TOPIC）映射回导入工具。
 */
@Component
public class ContentImportWriter {

    private final ContentOpsService content;

    public ContentImportWriter(ContentOpsService content) {
        this.content = content;
    }

    public List<OpsImportPorts.Written> write(ContentImportRecords.Batch batch, String batchLabel,
                                              OpsImportPorts.Actor actor) {
        List<ContentImport.Written> written = content.importContent(
                batch.articles().stream().map(ContentImportWriter::article).toList(),
                batch.topics().stream().map(ContentImportWriter::topic).toList(),
                batchLabel, new ContentOpsViews.Operator(actor.accountId(), actor.displayName()));
        return written.stream().map(item -> new OpsImportPorts.Written(switch (item.kind()) {
            case ARTICLE -> OpsImportRefKind.ARTICLE;
            case TOPIC -> OpsImportRefKind.TOPIC;
        }, item.reference(), item.targetId(), item.created())).toList();
    }

    static ContentImport.Article article(ContentImportRecords.Article record) {
        return new ContentImport.Article(record.articleId(), record.reference(), record.kind(), record.title(),
                record.authorKind(), record.authorOrganizationId(), record.authorName(), record.sponsored(),
                record.cityCode(), record.coverUrl(), record.videoUrl(), record.videoDurationSeconds(),
                record.videoOrientation(), record.videoCaption(), record.videoTags(), record.status(),
                record.publishedAt(),
                record.blocks() == null ? null : record.blocks().stream()
                        .map(block -> new ContentImport.Block(block.sortOrder(), block.blockType(), block.text(),
                                block.items().stream()
                                        .map(item -> new ContentImport.BlockItem(item.sortOrder(), item.title(),
                                                item.text()))
                                        .toList()))
                        .toList(),
                record.mentions() == null ? null : record.mentions().stream()
                        .map(mention -> new ContentImport.Mention(mention.sortOrder(), mention.refType(),
                                mention.targetId(), mention.title()))
                        .toList());
    }

    static ContentImport.Topic topic(ContentImportRecords.Topic record) {
        return new ContentImport.Topic(record.topicId(), record.reference(), record.title(), record.subtitle(),
                record.publisherKind(), record.publisherOrganizationId(), record.publisherName(), record.cityCode(),
                record.startsOn(), record.endsOn(), record.coverUrl(), record.status(),
                record.items() == null ? null : record.items().stream()
                        .map(item -> new ContentImport.TopicItem(item.sortOrder(), item.itemType(), item.targetId()))
                        .toList());
    }
}
