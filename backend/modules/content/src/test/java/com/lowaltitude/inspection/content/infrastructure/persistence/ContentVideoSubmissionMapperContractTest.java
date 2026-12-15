package com.lowaltitude.inspection.content.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.junit.jupiter.api.Test;

/**
 * 用户投稿（1.6.0）的 SQL 文本：只用绑定参数；只写本模块的表；生成的视频是已发布的 USER 视频；下线只动用户的视频；
 * 列和行记录一一对应。真实执行由一次性库上的迁移覆盖。
 */
class ContentVideoSubmissionMapperContractTest {

    @Test
    void everyStatementIsBoundAndOnlyWritesThisModulesTables() {
        Map<String, String> statements = statements();

        assertThat(statements).hasSize(ContentVideoSubmissionMapper.class.getDeclaredMethods().length);
        assertThat(statements.values()).allSatisfy(sql -> assertThat(sql).doesNotContain("${"));
        assertThat(statements.values()).allSatisfy(sql -> {
            String text = normalized(sql);
            for (String verb : List.of("INSERT INTO ", "UPDATE ", "DELETE FROM ")) {
                int at = text.indexOf(verb);
                if (at >= 0) {
                    assertThat(text.substring(at + verb.length())).startsWith("content_");
                }
            }
        });
        assertThat(normalized(sql("lockSubmitter")))
                .contains("pg_advisory_xact_lock(hashtextextended('content-submitter:' || CAST(#{accountId} AS text), 0))");
        assertThat(normalized(sql("countForReview"))).contains("CAST(#{status} AS varchar) IS NULL");
    }

    @Test
    void approvedVideosArePublishedUserVideosAndOnlyUserVideosAreTakenOffline() {
        assertThat(normalized(sql("insertVideo")))
                .contains("VALUES (#{videoId}, 'VIDEO', #{row.title}, 'USER', NULL, #{row.accountId}, #{authorName},"
                        + " false, #{row.cityCode}, #{row.coverUrl}, false, 'PUBLISHED', #{at},");
        assertThat(normalized(sql("offlineVideo")))
                .endsWith("WHERE id = #{videoId} AND author_kind = 'USER' AND status = 'PUBLISHED'");
        assertThat(normalized(sql("findMine"))).contains("AND s.status <> 'WITHDRAWN'")
                .endsWith("ORDER BY s.created_at DESC, s.id DESC LIMIT #{limit} OFFSET #{offset}");
        assertThat(normalized(sql("findForReview"))).contains("AND s.status <> 'WITHDRAWN'")
                .contains("ORDER BY (s.status = 'PENDING') DESC");
        assertThat(normalized(sql("lock"))).endsWith("WHERE s.id = #{id} FOR UPDATE");
    }

    @Test
    void selectedColumnsMatchTheRowRecordInOrder() {
        String text = normalized(ContentVideoSubmissionMapper.SUBMISSION_COLUMNS);
        List<String> columns = Arrays.stream(text.substring("SELECT ".length(), text.indexOf(" FROM "))
                        .split(","))
                .map(column -> camel(column.trim().substring(column.trim().indexOf('.') + 1)))
                .toList();
        assertThat(columns).containsExactlyElementsOf(Arrays.stream(
                ContentVideoSubmissionMapper.SubmissionRow.class.getRecordComponents()).map(RecordComponent::getName).toList());
    }

    private static String camel(String snake) {
        StringBuilder camel = new StringBuilder();
        boolean upper = false;
        for (char c : snake.toCharArray()) {
            if (c == '_') {
                upper = true;
            } else {
                camel.append(upper ? Character.toUpperCase(c) : c);
                upper = false;
            }
        }
        return camel.toString();
    }

    private static Map<String, String> statements() {
        Map<String, String> statements = new LinkedHashMap<>();
        for (Method method : ContentVideoSubmissionMapper.class.getDeclaredMethods()) {
            for (Annotation annotation : method.getAnnotations()) {
                String[] value = switch (annotation) {
                    case Select select -> select.value();
                    case Insert insert -> insert.value();
                    case Update update -> update.value();
                    default -> null;
                };
                if (value != null) {
                    statements.put(method.getName(), String.join("\n", value));
                }
            }
        }
        return statements;
    }

    private static String sql(String methodName) {
        String sql = statements().get(methodName);
        assertThat(sql).as(methodName).isNotNull();
        return sql;
    }

    private static String normalized(String sql) {
        return sql.replaceAll("\\s+", " ").trim();
    }
}
