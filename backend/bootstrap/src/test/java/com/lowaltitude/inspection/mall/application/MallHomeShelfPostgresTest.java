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
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Exercises the catalog mapper on a migrated test database. All fixtures are rolled back. */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class MallHomeShelfPostgresTest {

    private SqlSession session;
    private Connection db;
    private MallCatalogMapper mapper;

    @BeforeEach
    void connectToIsolatedDatabase() throws SQLException {
        var source = new UnpooledDataSource("org.postgresql.Driver", System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var config = new Configuration(new Environment("shelf-test", new JdbcTransactionFactory(), source));
        config.getTypeHandlerRegistry().register(PostgresUuidTypeHandler.class);
        config.addMapper(MallCatalogMapper.class);
        session = new SqlSessionFactoryBuilder().build(config).openSession(false);
        db = session.getConnection();
        try (var read = db.createStatement(); var rows = read.executeQuery("SELECT current_database()")) {
            rows.next();
            assertThat(rows.getString(1)).matches("inspection_e2e(_[a-z0-9_]+)?");
        }
        mapper = session.getMapper(MallCatalogMapper.class);
    }

    @AfterEach
    void discardFixtures() {
        if (session != null) {
            try {
                session.rollback(true);
            } finally {
                session.close();
            }
        }
    }

    @Test
    void pricesAndAvailabilityUseOnlyOffersThatCanSupplyTheRequestedShelf() throws Exception {
        var merchant = merchant();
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
    }

    @Test
    void localDefaultAlternatesCategoriesUsingEligibleOffersAndPagesTheSameOrder() throws SQLException {
        var key = UUID.randomUUID().toString();
        var first = merchant();
        var second = merchant();
        var robotics = product(key, "ROBOT", 5);
        var olderRobotics = product(key, "ROBOT", 4);
        var popularDrone = product(key, "DRONE", 3);
        var otherDrone = product(key, "DRONE", 2);
        var courierParts = product(key, "PARTS", 1);
        rankedOffer(robotics, first, "370500", 500, true, 5, 1);
        rankedOffer(olderRobotics, first, "370500", 400, true, 20, 1);
        rankedOffer(olderRobotics, first, "370500", 400, true, 0, 1);
        rankedOffer(popularDrone, first, "370500", 300, true, 10, 1);
        rankedOffer(popularDrone, second, "370500", 300, true, 10, 1);
        rankedOffer(otherDrone, first, "370500", 200, true, 10, 1);
        rankedOffer(courierParts, first, "370500", 100, false, 1, 1);
        // These pickup offers must not change the parts' local rank.
        rankedOffer(courierParts, second, "370100", 80, true, 0, 1);
        rankedOffer(courierParts, second, null, 80, true, 0, 1);
        rankedOffer(courierParts, second, "370500", 80, true, 0, 0);

        assertThat(mapper.countProducts("370500", "ALL", key, List.of(), List.of(), List.of(),
                null, null, null, "LOCAL")).isEqualTo(5);
        var order = List.of(robotics, popularDrone, courierParts, otherDrone, olderRobotics);
        assertThat(ids(key, "LOCAL", "DEFAULT", 4, 0)).containsExactlyElementsOf(order.subList(0, 4));
        assertThat(ids(key, "LOCAL", "DEFAULT", 4, 4)).containsExactly(olderRobotics);
        assertThat(ids(key, "LOCAL", "DEFAULT", 20, 0)).containsExactlyElementsOf(order);
        assertThat(ids(key, "LOCAL", "PRICE_ASC", 20, 0))
                .containsExactly(courierParts, otherDrone, popularDrone, olderRobotics, robotics);
        assertThat(ids(key, "LOCAL", "PRICE_DESC", 20, 0))
                .containsExactly(robotics, olderRobotics, popularDrone, otherDrone, courierParts);
        assertThat(ids(key, "CITY", "DEFAULT", 20, 0))
                .containsExactly(courierParts, otherDrone, popularDrone, olderRobotics, robotics);

        try (var soldOut = db.prepareStatement("""
                UPDATE mall_offer SET stock_quantity = 0 WHERE sku_id IN
                    (SELECT id FROM mall_sku WHERE product_id = ?)
                """)) {
            soldOut.setObject(1, robotics);
            soldOut.executeUpdate();
        }
        session.clearCache();
        assertThat(ids(key, "LOCAL", "DEFAULT", 4, 0))
                .containsExactly(popularDrone, olderRobotics, courierParts, otherDrone);

        try (var suspend = db.prepareStatement("UPDATE identity_organization SET listing_suspended = true WHERE id = ?")) {
            suspend.setObject(1, first);
            suspend.executeUpdate();
        }
        session.clearCache();
        assertThat(ids(key, "LOCAL", "DEFAULT", 4, 0)).containsExactly(popularDrone);
    }

    private List<UUID> ids(String key, String shelf, String sort, int size, int offset) {
        return mapper.findProducts("370500", "ALL", key, List.of(), List.of(), List.of(),
                        null, null, null, shelf, sort, size, offset).stream()
                .map(MallRows.ProductCardRow::productId).toList();
    }

    private UUID merchant() throws SQLException {
        var id = UUID.randomUUID();
        try (var insert = db.prepareStatement("""
                INSERT INTO identity_organization(id, organization_code, organization_name, organization_type)
                VALUES (?, ?, 'Local shelf fixture', 'PROVIDER')
                """)) {
            insert.setObject(1, id);
            insert.setString(2, id.toString());
            insert.executeUpdate();
        }
        return id;
    }

    private UUID product(String key, String category, int catalogRank) throws SQLException {
        var id = UUID.randomUUID();
        try (var insert = db.prepareStatement("""
                INSERT INTO mall_product(id, name, category, sale_mode, status, sort_order)
                VALUES (?, ?, ?, 'BUY', 'PUBLISHED', ?)
                """)) {
            insert.setObject(1, id);
            insert.setString(2, key);
            insert.setString(3, category);
            insert.setInt(4, catalogRank);
            insert.executeUpdate();
        }
        return id;
    }

    private void rankedOffer(UUID product, UUID merchant, String city, long amount, boolean pickup,
                             int daysAgo, int stock) throws SQLException {
        var sku = offer(db, product, merchant, city, amount, true, stock);
        try (var setup = db.prepareStatement("""
                UPDATE mall_offer SET pickup_point = ?, created_at = now() - ? * interval '1 day' WHERE sku_id = ?
                """)) {
            setup.setString(1, pickup ? "local pickup" : null);
            setup.setInt(2, daysAgo);
            setup.setObject(3, sku);
            setup.executeUpdate();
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

    private static UUID offer(Connection db, UUID product, UUID merchant, String city, long amount,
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
        return sku;
    }
}
