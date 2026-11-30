package com.lowaltitude.inspection.opsimport.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.groups.Tuple.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.content.application.ops.ContentImport;
import com.lowaltitude.inspection.content.application.ops.ContentOpsService;
import com.lowaltitude.inspection.content.application.ops.ContentOpsViews;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** CONTENT 类写入器：导入工具的记录一一映射成内容模块的导入记录（null 子表保留为 null），写回的结果按类别映射。 */
class ContentImportWriterTest {

    private static final UUID ARTICLE = UUID.fromString("e1000000-0000-4000-8000-000000000001");
    private static final UUID TOPIC = UUID.fromString("e3000000-0000-4000-8000-000000000001");
    private static final UUID EAGLE = UUID.fromString("f2000000-0000-4000-8000-000000000001");
    private static final UUID DOG = UUID.fromString("c2000000-0000-4000-8000-000000000401");
    private static final UUID ACTOR = UUID.fromString("90000000-0000-4000-8000-0000000000b1");
    private static final OffsetDateTime PUBLISHED = OffsetDateTime.parse("2026-12-06T09:00+08:00");

    private final ContentOpsService content = mock(ContentOpsService.class);
    private final ContentImportWriter writer = new ContentImportWriter(content);

    @Test
    @SuppressWarnings("unchecked")
    void mapsRecordsToTheContentModuleAndResultsBack() {
        when(content.importContent(anyList(), anyList(), eq("批次 abcd1234"), any())).thenReturn(List.of(
                new ContentImport.Written(ContentImport.Kind.ARTICLE, "A1", ARTICLE, true),
                new ContentImport.Written(ContentImport.Kind.TOPIC, "T1", TOPIC, false)));
        ContentImportRecords.Batch batch = new ContentImportRecords.Batch(
                List.of(new ContentImportRecords.Article(ARTICLE, "A1", "CASE", "园区夜巡怎么做", "PROVIDER", EAGLE,
                        "鹰眼智能巡检", false, "370500", "https://media.example.com/c.webp", null, null, null, null,
                        List.of(), "PUBLISHED", PUBLISHED,
                        List.of(new ContentImportRecords.Block(1, "FACTS", null,
                                List.of(new ContentImportRecords.BlockItem(1, "航时", "90 分钟")))),
                        null)),
                List.of(new ContentImportRecords.Topic(TOPIC, "T1", "东营冬季低空周", null, "PLATFORM", null, "东营城市运营中心",
                        "370500", LocalDate.of(2026, 12, 6), LocalDate.of(2026, 12, 12), null, "DRAFT",
                        List.of(new ContentImportRecords.TopicItem(1, "ARTICLE", ARTICLE),
                                new ContentImportRecords.TopicItem(2, "ACTIVITY", DOG)))));

        List<OpsImportPorts.Written> written = writer.write(batch, "批次 abcd1234",
                new OpsImportPorts.Actor(ACTOR, "平台运营（示例）"));

        assertThat(written).extracting(OpsImportPorts.Written::kind, OpsImportPorts.Written::reference,
                OpsImportPorts.Written::targetId, OpsImportPorts.Written::created)
                .containsExactly(tuple(OpsImportRefKind.ARTICLE, "A1", ARTICLE, true),
                        tuple(OpsImportRefKind.TOPIC, "T1", TOPIC, false));

        ArgumentCaptor<List<ContentImport.Article>> articles = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<List<ContentImport.Topic>> topics = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<ContentOpsViews.Operator> operator = ArgumentCaptor.forClass(ContentOpsViews.Operator.class);
        verify(content).importContent(articles.capture(), topics.capture(), eq("批次 abcd1234"), operator.capture());
        assertThat(operator.getValue()).isEqualTo(new ContentOpsViews.Operator(ACTOR, "平台运营（示例）"));

        ContentImport.Article article = articles.getValue().get(0);
        assertThat(article.articleId()).isEqualTo(ARTICLE);
        assertThat(article.kind()).isEqualTo("CASE");
        assertThat(article.authorOrganizationId()).isEqualTo(EAGLE);
        assertThat(article.status()).isEqualTo("PUBLISHED");
        assertThat(article.publishedAt()).isEqualTo(PUBLISHED);
        assertThat(article.blocks()).singleElement().satisfies(block -> {
            assertThat(block.sortOrder()).isEqualTo(1);
            assertThat(block.blockType()).isEqualTo("FACTS");
            assertThat(block.items()).containsExactly(new ContentImport.BlockItem(1, "航时", "90 分钟"));
        });
        // 这一批没带 07d 表：提到的对象保持 null，内容模块不动原有的。
        assertThat(article.mentions()).isNull();

        ContentImport.Topic topic = topics.getValue().get(0);
        assertThat(topic.topicId()).isEqualTo(TOPIC);
        assertThat(topic.publisherKind()).isEqualTo("PLATFORM");
        assertThat(topic.publisherOrganizationId()).isNull();
        assertThat(topic.startsOn()).isEqualTo(LocalDate.of(2026, 12, 6));
        assertThat(topic.items()).containsExactly(new ContentImport.TopicItem(1, "ARTICLE", ARTICLE),
                new ContentImport.TopicItem(2, "ACTIVITY", DOG));
    }

    @Test
    void nullTablesStayNullForTopicsToo() {
        ContentImport.Topic topic = ContentImportWriter.topic(new ContentImportRecords.Topic(TOPIC, "T1", "专题", null,
                "PLATFORM", null, "平台", "370500", LocalDate.of(2026, 12, 6), LocalDate.of(2026, 12, 6), null,
                "DRAFT", null));
        assertThat(topic.items()).isNull();

        ContentImport.Article article = ContentImportWriter.article(new ContentImportRecords.Article(ARTICLE, "A1",
                "KNOWLEDGE", "知识", "PLATFORM", null, "平台", false, null, null, null, null, null, null, List.of(),
                "DRAFT", null, null, null));
        assertThat(article.blocks()).isNull();
        assertThat(article.mentions()).isNull();
    }
}
