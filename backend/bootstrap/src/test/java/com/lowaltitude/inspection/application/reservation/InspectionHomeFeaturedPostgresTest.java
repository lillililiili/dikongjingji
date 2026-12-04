package com.lowaltitude.inspection.application.reservation;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import com.lowaltitude.inspection.infrastructure.persistence.InspectionServiceCatalogMapper;
import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Runs against a migrated, isolated inspection_e2e_* database with an existing operator. */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class InspectionHomeFeaturedPostgresTest {
    @Test
    void ranksNewListingsUntilAnEligibleServiceHasAVerifiedLocalOrder() throws Exception {
        String query = InspectionServiceCatalogMapper.class.getMethod("findHomeFeatured", String.class, int.class)
                .getAnnotation(Select.class).value()[0].replace("#{cityCode}", "'990201'").replace("#{limit}", "4");
        try (var db = DriverManager.getConnection(System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"))) {
            db.setAutoCommit(false);
            try (var sql = db.createStatement()) {
                try (var database = sql.executeQuery("SELECT current_database()")) {
                    database.next();
                    assertThat(database.getString(1)).startsWith("inspection_e2e_");
                }
                sql.execute(Files.readString(Path.of("../modules/inspection/src/test/sql/home-featured-fixture.sql")));
                assertThat(names(sql, query)).containsExactly("fixture 5", "fixture 4", "fixture 3", "fixture 2");
                sql.execute("SELECT pg_temp.home_complete(1, '990202')");
                assertThat(names(sql, query)).containsExactly("fixture 5", "fixture 4", "fixture 3", "fixture 2");

                sql.execute("SELECT pg_temp.home_change(1, 'PUBLISH', '上架', '2002-01-01')");
                sql.execute("SELECT pg_temp.home_change(2, 'IMPORT', '新建服务，状态 ACTIVE', '2001-01-03')");
                sql.execute("SELECT pg_temp.home_change(2, 'IMPORT', '更新服务，状态 ACTIVE', '2003-01-01')");
                sql.execute("SELECT pg_temp.home_change(4, 'UPDATE', '修改描述', '2003-01-02')");
                assertThat(names(sql, query)).containsExactly("fixture 1", "fixture 5", "fixture 4", "fixture 3");
                sql.execute("SELECT pg_temp.home_change(2, 'IMPORT', '更新服务，状态 DISABLED', '2004-01-01')");
                sql.execute("SELECT pg_temp.home_change(2, 'IMPORT', '更新服务，状态 ACTIVE', '2004-01-02')");
                assertThat(names(sql, query)).containsExactly("fixture 2", "fixture 1", "fixture 5", "fixture 4");

                sql.execute("SELECT pg_temp.home_complete(1, '990201')");
                assertThat(names(sql, query)).containsExactly("fixture 1");
                sql.execute("SELECT pg_temp.home_complete(3, '990201')");
                sql.execute("SELECT pg_temp.home_complete(3, '990201')");
                assertThat(names(sql, query)).containsExactly("fixture 3", "fixture 1");
                sql.execute("""
                        UPDATE inspection_service SET status = 'DISABLED'
                        WHERE id IN (SELECT id FROM home_fixture WHERE n IN (1, 3))
                        """);
                assertThat(names(sql, query)).containsExactly("fixture 2", "fixture 5", "fixture 4");
                sql.execute("SELECT pg_temp.home_change(4, 'PUBLISH', '上架', '2006-01-01')");
                sql.execute("SELECT pg_temp.home_change(5, 'PUBLISH', '上架', '2006-01-01')");
                List<String> tied = names(sql, "SELECT 'fixture ' || n AS name FROM home_fixture WHERE n IN (4,5) ORDER BY id");
                assertThat(names(sql, query)).containsExactly(tied.get(0), tied.get(1), "fixture 2");
            } finally {
                db.rollback();
            }
        }
    }

    private List<String> names(Statement sql, String query) throws Exception {
        List<String> result = new ArrayList<>();
        try (var rows = sql.executeQuery(query)) {
            while (rows.next()) {
                result.add(rows.getString("name"));
            }
        }
        return result;
    }
}
