package com.lowaltitude.inspection.mall.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.infrastructure.persistence.PostgresUuidTypeHandler;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogMapper;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Exercises the catalog mapper on a migrated test database. All fixtures are rolled back. */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class MallHomeShelfPostgresTest {

    @Test
    void pricesAndAvailabilityUseOnlyOffersThatCanSupplyTheRequestedShelf() throws Exception {
        var source = new UnpooledDataSource("org.postgresql.Driver", System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var config = new Configuration(new Environment("shelf-test", new JdbcTransactionFactory(), source));
        config.getTypeHandlerRegistry().register(PostgresUuidTypeHandler.class);
        config.addMapper(MallCatalogMapper.class);
        try (var session = new SqlSessionFactoryBuilder().build(config).openSession(false)) {
            var db = session.getConnection();
            try (var read = db.createStatement(); var rows = read.executeQuery("SELECT current_database()")) {
                rows.next();
                assertThat(rows.getString(1)).matches("inspection_e2e(_[a-z0-9_]+)?");
            }
            try {
                UUID merchant;
                try (var read = db.createStatement(); var rows = read.executeQuery(
                        "SELECT id FROM identity_organization WHERE NOT listing_suspended ORDER BY id LIMIT 1")) {
                    assertThat(rows.next()).as("test merchant").isTrue();
                    merchant = rows.getObject(1, UUID.class);
                }
                var id = UUID.randomUUID();
                try (var add = db.prepareStatement(
                        "INSERT INTO mall_product(id, category, name, sale_mode, status) VALUES (?, 'ROBOT', ?, 'BUY', 'PUBLISHED')")) {
                    add.setObject(1, id);
                    add.setString(2, id.toString());
                    add.executeUpdate();
                }
                offer(db, id, merchant, "370500", 300, false, 1);
                offer(db, id, merchant, "370500", 100, true, 0);
                offer(db, id, merchant, null, 250, true, null);
                offer(db, id, merchant, null, 120, false, 1);
                offer(db, id, merchant, "370100", 110, true, 1);
                var mapper = session.getMapper(MallCatalogMapper.class);
                assertPrice(mapper, id, "370500", "LOCAL", 300);
                assertPrice(mapper, id, "370500", "CITY", 250);
                assertPrice(mapper, id, "370500", "NATIONWIDE", 250);
                assertPrice(mapper, id, "370100", "LOCAL", 110);
                assertPrice(mapper, id, "370500", null, 100);
                assertThat(mapper.countProducts("370700", "ALL", id.toString(), List.of(), List.of(), List.of(),
                        null, null, null, "LOCAL")).isZero();

                try (var change = db.prepareStatement("UPDATE mall_product SET sale_mode = 'RENT' WHERE id = ?")) {
                    change.setObject(1, id);
                    change.executeUpdate();
                }
                try (var units = db.prepareStatement("""
                        UPDATE mall_offer o SET price_unit = CASE WHEN price_amount_minor = 100 THEN 'HALF_DAY' ELSE 'DAY' END
                        FROM mall_sku s WHERE o.sku_id = s.id AND s.product_id = ?
                        """)) {
                    units.setObject(1, id);
                    units.executeUpdate();
                }
                session.clearCache();
                assertThat(mapper.findProducts("370500", "ALL", id.toString(), List.of(), List.of(), List.of(),
                        null, null, null, "LOCAL", "DEFAULT", 4, 0)).singleElement().satisfies(row -> {
                            assertThat(row.fromAmountMinor()).isEqualTo(100L);
                            assertThat(row.priceUnit()).isEqualTo("HALF_DAY");
                        });
            } finally {
                session.rollback(true);
            }
        }
    }

    private static void assertPrice(MallCatalogMapper mapper, UUID id, String city, String shelf, long price) {
        var rows = mapper.findProducts(city, "ALL", id.toString(), List.of(), List.of(), List.of(),
                null, null, null, shelf, "DEFAULT", 4, 0);
        assertThat(rows).singleElement().satisfies(row -> {
            assertThat(row.productId()).isEqualTo(id);
            assertThat(row.fromAmountMinor()).isEqualTo(price);
            assertThat(row.sellerCount()).isEqualTo(1L);
        });
    }

    private static void offer(Connection db, UUID product, UUID merchant, String city, long amount,
                              boolean express, Integer stock) throws SQLException {
        var sku = UUID.randomUUID();
        try (var insertSku = db.prepareStatement("INSERT INTO mall_sku(id, product_id, name) VALUES (?, ?, ?)")) {
            insertSku.setObject(1, sku);
            insertSku.setObject(2, product);
            insertSku.setString(3, sku.toString());
            insertSku.executeUpdate();
        }
        try (var insert = db.prepareStatement("""
                INSERT INTO mall_offer(sku_id, merchant_id, merchant_kind, city_code, price_amount_minor,
                                       express_available, pickup_point, stock_quantity)
                VALUES (?, ?, 'LOCAL_STORE', ?, ?, ?, 'test pickup point', ?)
                """)) {
            insert.setObject(1, sku);
            insert.setObject(2, merchant);
            insert.setString(3, city);
            insert.setLong(4, amount);
            insert.setBoolean(5, express);
            insert.setObject(6, stock);
            insert.executeUpdate();
        }
    }
}
