package com.lowaltitude.inspection.mall.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.PromotionTargetMapper;
import com.lowaltitude.inspection.infrastructure.persistence.PostgresUuidTypeHandler;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper;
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
        config.addMapper(MallCatalogOpsMapper.class);
        config.addMapper(PromotionTargetMapper.class);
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
    void promotionTargetQueryDoesNotNeedStorefrontSelectionArguments() throws SQLException {
        var id = product("轮播选择器", "DRONE", 1);
        offer(db, id, merchant(), "370500", 3000, true, 1);
        var targets = session.getMapper(PromotionTargetMapper.class);
        var query = new PromotionTargetMapper.Query("370500", "CITY", id, null, null, null);
        assertThat(targets.products(query)).extracting(PromotionTargetMapper.Row::id).containsExactly(id);
        assertThat(targets.categories("370500", "CITY", "DRONE")).containsExactly("DRONE");
    }

    @Test
    void facetsCardAndPriceUseOneEligibleSupplyAndAComparableParameter() throws SQLException {
        var ops = session.getMapper(MallCatalogOpsMapper.class);
        var supplier = merchant();
        var brand = "样机" + UUID.randomUUID();
        var id = product("测试设备甲", "DRONE", 5);
        var local = offer(db, id, supplier, "370500", 3800, true, 1);
        var wrongCity = offer(db, id, supplier, "370100", 4900, true, 1);
        var national = offer(db, id, supplier, null, 2100, true, 1);
        update("UPDATE mall_offer SET fulfilled_from = '东营仓' WHERE sku_id = ?", local);
        update("UPDATE mall_offer SET fulfilled_from = '济南仓' WHERE sku_id = ?", wrongCity);
        update("UPDATE mall_offer SET fulfilled_from = '全国仓' WHERE sku_id = ?", national);
        update("UPDATE mall_product SET cover_url = 'https://example.org/sample.jpg' WHERE id = ?", id);
        assertThat(ops.saveProfile(id, brand, "AX-990", "工业巡检,地理测绘")).isOne();
        var at = java.time.OffsetDateTime.now();
        ops.insertSpec(id, "机身", "红", null, false, 0, at);
        ops.insertSpec(id, "续航", "59", "分钟", true, 1, at);
        for (int i = 2; i < 5; i++) ops.insertSpec(id, "参数" + i, "值", null, true, i, at);
        var read = new MallCatalogReadService(new PostgresMallCatalogReadStore(mapper), ignored -> false);
        var page = read.listProducts(new MallProductSearch("370500", "DRONE", "ax-99", List.of("BUY"),
                null, List.of("LOCAL_STORE"), 3700L, 4000L, "PRICE_ASC", 1, 1, supplier, "CITY",
                new MallSelection.Filter(brand, "工业巡检", "续航", "59分钟", "东营仓"), true));
        assertThat(page.total()).isOne();
        assertThat(page.items()).singleElement().satisfies(card -> {
            assertThat(card.brand()).isEqualTo(brand);
            assertThat(card.model()).isEqualTo("AX-990");
            assertThat(card.scenes()).containsExactly("工业巡检", "地理测绘");
            assertThat(card.specs()).hasSize(3);
            assertThat(card.specs().getFirst()).isEqualTo(new MallSpecView("续航", "59", "分钟", true));
            assertThat(card.price().fromAmountMinor()).isEqualTo(3800L);
        });
        var facets = page.facets();
        assertThat(facets.fulfilledFrom()).containsExactlyInAnyOrder("东营仓", "全国仓");
        assertThat(facets.scenes()).containsExactly("工业巡检", "地理测绘");
        assertThat(facets.sceneCovers().get("地理测绘").url()).isEqualTo("https://example.org/sample.jpg");
        assertThat(facets.parameters()).contains(new MallSelection.Parameter("续航", List.of("59分钟")))
                .doesNotContain(new MallSelection.Parameter("机身", List.of("红")));
        assertThat(read.findProduct(id, "370500").specs()).hasSize(5);
        for (var f : List.of(new MallSelection.Filter(brand, "工业巡检", "续航", "59", "东营仓"),
                new MallSelection.Filter(brand, "工业巡检", "机身", "红", "东营仓"),
                new MallSelection.Filter(brand, "工业巡检", "续航", "59分钟", "济南仓"))) {
            assertThat(mapper.countProducts("370500", "ALL", null, List.of(), List.of(), List.of(), null, null,
                    supplier, "CITY", f)).isZero();
        }
        update("UPDATE mall_offer SET stock_quantity = 0 WHERE sku_id = ?", local);
        session.clearCache();
        assertThat(mapper.facets("370500", "DRONE", "LOCAL", supplier)).isEmpty();
        assertThat(mapper.facets("370500", "DRONE", "NATIONWIDE", supplier)).isNotEmpty();
    }

    @Test
    void operationsArchiveIsIndependentOfMerchantVisibilityAndStock() throws SQLException {
        var ops = session.getMapper(MallCatalogOpsMapper.class);
        var supplier = merchant();
        var id = product("归档演练", "ROBOT", 1);
        var sku = offer(db, id, supplier, "370500", 5800, true, 2);
        var at = java.time.OffsetDateTime.now();
        var token = UUID.randomUUID().toString();
        update("UPDATE mall_product SET owner_organization_id = ? WHERE id = ?", supplier, id);
        assertThat(ops.saveProfile(id, "示例", token, "家庭陪伴")).isOne();
        assertThat(ops.setArchive(id, 0, true, "禁止在售归档", at)).isZero();
        assertThat(ops.updateProductStatus(id, "OFFLINE", 0, at)).isOne();
        assertThat(ops.setArchive(id, 1, true, "资料整理", at)).isOne();
        assertThat(ops.setArchive(id, 1, false, "旧版本", at)).isZero();
        assertThat(ops.countProducts(token, null, null, null, null, false)).isZero();
        assertThat(ops.countProducts(token, null, null, null, supplier, false)).isOne();
        assertThat(ops.findProducts(token, null, null, null, null, true, 20, 0)).singleElement().satisfies(row -> {
            assertThat(row.productId()).isEqualTo(id);
            assertThat(row.archiveReason()).isEqualTo("资料整理");
            assertThat(row.archivedAt()).isNotNull();
        });
        assertThat(ops.setArchive(id, 2, false, "恢复", at)).isOne();
        assertThat(ops.findProduct(id).status()).isEqualTo("OFFLINE");
        assertThat(ops.findProduct(id).archiveReason()).isNull();
        assertThat(ops.updateProduct(id, "PARTS", "归档演练", null, null, null, 0, 3, at)).isOne();
        assertThat(ops.findProduct(id).sceneNames()).isEmpty();
        assertThat(ops.findOffers(id)).singleElement().satisfies(o -> {
            assertThat(o.skuId()).isEqualTo(sku);
            assertThat(o.stockQuantity()).isEqualTo(2);
        });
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
                null, null, null, "LOCAL", null)).isZero();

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
                null, null, null, "LOCAL", null, "DEFAULT", 4, 0)).singleElement().satisfies(row -> {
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
                null, null, null, "LOCAL", null)).isEqualTo(5);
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

    @Test
    void customerSignalsArePrivateAndAreRemovedWhenTheirSourceStopsBeingActive() throws SQLException {
        var seller = merchant();
        var viewer = UUID.randomUUID();
        var other = UUID.randomUUID();
        for (var id : List.of(viewer, other)) {
            update("INSERT INTO identity_user(id, login_name, display_name, password_hash) VALUES (?, ?, 'Fixture', 'unused')",
                    id, "fixture-" + id.toString().substring(0, 12));
        }
        var drone = product("neutral", "DRONE", 5);
        var similar = product("related", "ROBOT", 2);
        var target = product("selected", "ROBOT", 3);
        var outside = product("different city", "PARTS", 0);
        var soldOut = product("zero stock", "DRONE", 0);
        offer(db, drone, seller, "399901", 100, true, 1);
        offer(db, similar, seller, "399901", 100, true, 1);
        var sku = offer(db, target, seller, "399901", 100, true, 1);
        offer(db, outside, seller, "399902", 100, true, 1);
        offer(db, soldOut, seller, "399901", 100, true, 0);
        var candidates = List.of(drone, similar, target, outside, soldOut);
        // Drone gets +4 mild main-business priority even when its catalog sort_order is later than robots.
        var neutral = List.of(drone, similar, target);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).isEqualTo(neutral);
        assertThat(recommended(viewer, candidates, List.of(target), List.of())).containsExactly(target, similar, drone);
        // Viewing an unavailable item can still express interest in its category, never make it eligible.
        assertThat(recommended(viewer, candidates, List.of(outside, soldOut, target), List.of()))
                .containsExactly(target, drone, similar);
        assertThat(recommended(viewer, candidates, List.of(), List.of(target))).containsExactly(target, drone, similar);
        // Device high-intent engagement (+14/+6) and 4x unclicked fatigue (-10) adjust order as specified.
        assertThat(recommended(viewer, candidates, List.of(), List.of(), List.of(target), List.of()))
                .containsExactly(target, similar, drone);
        assertThat(recommended(viewer, candidates, List.of(), List.of(), List.of(), List.of(drone)))
                .containsExactly(similar, target, drone);
        update("INSERT INTO favorite_item(account_id, target_type, target_id, title, favorited_at) "
                + "VALUES (?, 'PRODUCT', ?, 'Fixture', now())", viewer, target);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).containsExactly(target, similar, drone);
        assertThat(recommended(other, candidates, List.of(), List.of())).isEqualTo(neutral);
        update("UPDATE favorite_item SET removed_at = now() WHERE account_id = ?", viewer);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).isEqualTo(neutral);

        // Active inquiry within 90 days boosts like cart (+16/+8), unless closed by the customer.
        var inquiry = UUID.randomUUID();
        update("""
                INSERT INTO mall_inquiry(id, account_id, buyer_kind, buyer_contact_name, product_id, product_name,
                    requirement, quantity, city_code, status, quote_deadline, idempotency_key, request_hash)
                VALUES (?, ?, 'PERSONAL', 'Fixture', ?, 'Fixture', '巡检测试', 1, '399901', 'OPEN',
                    now() + interval '3 days', gen_random_uuid(), repeat('b', 64))
                """, inquiry, viewer, target);
        update("""
                INSERT INTO mall_inquiry_invitation(inquiry_id, offer_id, merchant_id, merchant_name, merchant_kind)
                SELECT ?, id, ?, 'Fixture', 'LOCAL_STORE' FROM mall_offer WHERE sku_id = ?
                """, inquiry, seller, sku);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).containsExactly(target, similar, drone);
        assertThat(recommended(other, candidates, List.of(), List.of())).isEqualTo(neutral);
        update("UPDATE mall_inquiry SET status = 'CLOSED', close_reason = 'CUSTOMER', closed_at = now() WHERE id = ?", inquiry);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).isEqualTo(neutral);

        update("INSERT INTO mall_cart_item(account_id, offer_id, quantity) SELECT ?, id, 1 FROM mall_offer WHERE sku_id = ?",
                viewer, sku);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).containsExactly(target, similar, drone);
        // Other sellers still supply these products, but this seller's cart line has become invalid.
        var alternate = merchant();
        for (UUID product : neutral) offer(db, product, alternate, "399901", 100, true, 1);
        update("UPDATE identity_organization SET listing_suspended = true WHERE id = ?", seller);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).isEqualTo(neutral);
        update("UPDATE identity_organization SET listing_suspended = false WHERE id = ?", seller);
        update("DELETE FROM mall_cart_item WHERE account_id = ?", viewer);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).isEqualTo(neutral);

        var order = UUID.randomUUID();
        update("""
                INSERT INTO trade_order(id, order_no, buyer_id, merchant_id, merchant_kind, merchant_name, sub_mchid,
                    source, city_code, status, delivery_mode, goods_minor, payable_minor, paid_minor, paid_at,
                    pay_before, idempotency_key, request_hash)
                VALUES (?, ?, ?, ?, 'LOCAL_STORE', 'Fixture', '12345678', 'MALL', '399901', 'PAID', 'EXPRESS',
                    100, 100, 100, now(), now(), gen_random_uuid(), repeat('a', 64))
                """, order, "MO" + order.toString().substring(0, 16), viewer, seller);
        update("""
                INSERT INTO trade_order_line(order_id, product_id, offer_id, product_name, sku_name,
                    unit_amount_minor, quantity, subtotal_minor)
                SELECT ?, ?, id, 'Fixture', 'Fixture', 100, 1, 100 FROM mall_offer WHERE sku_id = ?
                """, order, target, sku);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).containsExactly(similar, drone, target);
        // A robot with 3+ recent buyers (+6) overtakes an unbought drone (+4) under mild priority.
        var extraOrders = new java.util.ArrayList<UUID>();
        for (int b = 0; b < 2; b++) {
            var extraBuyer = UUID.randomUUID();
            var extraOrder = UUID.randomUUID();
            extraOrders.add(extraOrder);
            update("INSERT INTO identity_user(id, login_name, display_name, password_hash) VALUES (?, ?, 'Fixture', 'unused')",
                    extraBuyer, "buyer-" + extraBuyer.toString().substring(0, 12));
            update("""
                    INSERT INTO trade_order(id, order_no, buyer_id, merchant_id, merchant_kind, merchant_name, sub_mchid,
                        source, city_code, status, delivery_mode, goods_minor, payable_minor, paid_minor, paid_at,
                        pay_before, idempotency_key, request_hash)
                    VALUES (?, ?, ?, ?, 'LOCAL_STORE', 'Fixture', '12345678', 'MALL', '399901', 'PAID', 'EXPRESS',
                        100, 100, 100, now(), now(), gen_random_uuid(), repeat('a', 64))
                    """, extraOrder, "MO" + extraOrder.toString().substring(0, 16), extraBuyer, seller);
            update("""
                    INSERT INTO trade_order_line(order_id, product_id, offer_id, product_name, sku_name,
                        unit_amount_minor, quantity, subtotal_minor)
                    SELECT ?, ?, id, 'Fixture', 'Fixture', 100, 1, 100 FROM mall_offer WHERE sku_id = ?
                    """, extraOrder, target, sku);
            update("UPDATE trade_order SET paid_at = now() - interval '45 days' WHERE id = ?", extraOrder);
        }
        // With 1 buyer (+2), target rises above similar robot but stays behind drone (+4); with 3 buyers (+6), target leads.
        assertThat(recommended(null, candidates, List.of(), List.of())).containsExactly(drone, target, similar);
        update("UPDATE trade_order SET paid_at = now() WHERE id IN (?, ?)", extraOrders.get(0), extraOrders.get(1));
        assertThat(recommended(null, candidates, List.of(), List.of())).containsExactly(target, drone, similar);
        update("UPDATE trade_order SET paid_at = now() - interval '45 days' WHERE id IN (?, ?, ?)",
                order, extraOrders.get(0), extraOrders.get(1));
        assertThat(recommended(null, candidates, List.of(), List.of())).isEqualTo(neutral);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).containsExactly(similar, drone, target);
        update("UPDATE trade_order SET paid_at = now() - interval '91 days' WHERE id = ?", order);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).isEqualTo(neutral);
        update("UPDATE trade_order SET paid_at = now() WHERE id = ?", order);
        update("UPDATE trade_order SET status = 'REFUNDED', refunded_minor = paid_minor WHERE id = ?", order);
        assertThat(recommended(viewer, candidates, List.of(), List.of())).isEqualTo(neutral);
        assertThat(recommended(null, candidates, List.of(), List.of())).isEqualTo(neutral);
    }

    @Test
    void newAndCompleteProductsArePreferredAndSmallShelvesStillShowLocalGoods() throws SQLException {
        var seller = merchant();
        var older = product("old", "RENTAL", 1);
        var fresh = product("fresh", "ROBOT", 2);
        var detailed = product("complete", "PARTS", 3);
        var products = List.of(older, fresh, detailed);
        for (UUID id : products) offer(db, id, seller, "399903", 100, true, 1);
        update("UPDATE mall_product SET created_at = now() - interval '60 days' WHERE id IN (?, ?)", older, detailed);
        update("UPDATE mall_product SET cover_url = 'https://example.org/item.jpg', summary = 'description' WHERE id = ?", detailed);
        var store = new PostgresMallCatalogReadStore(mapper);
        var criteria = new MallProductCriteria("399903", "ALL", null, List.of(), List.of(), List.of(),
                null, null, null, "CITY");
        assertThat(store.findRecommended(criteria, null, List.of(), List.of(), List.of(), List.of(), 1000, 0).stream()
                .map(MallRows.ProductCardRow::productId).filter(products::contains)).containsExactly(detailed, fresh, older);
        assertThat(mapper.findRecommended("399903", "NATIONWIDE", null, List.of(), List.of(),
                List.of(), List.of(), List.of(), 1000, 0))
                .extracting(MallRows.ProductCardRow::productId).doesNotContainAnyElementsOf(products);
    }

    private List<UUID> recommended(UUID account, List<UUID> candidates, List<UUID> viewed, List<UUID> searched) {
        return recommended(account, candidates, viewed, searched, List.of(), List.of());
    }

    private List<UUID> recommended(UUID account, List<UUID> candidates, List<UUID> viewed, List<UUID> searched,
                                   List<UUID> engaged, List<UUID> skipped) {
        session.clearCache();
        return mapper.findRecommended("399901", "CITY", account, viewed, searched, engaged, skipped,
                        List.of(), 1000, 0).stream()
                .map(MallRows.ProductCardRow::productId).filter(candidates::contains).toList();
    }

    private void update(String sql, Object... values) throws SQLException {
        try (var statement = db.prepareStatement(sql)) {
            for (int i = 0; i < values.length; i++) statement.setObject(i + 1, values[i]);
            assertThat(statement.executeUpdate()).isPositive();
        }
    }

    private List<UUID> ids(String key, String shelf, String sort, int size, int offset) {
        return mapper.findProducts("370500", "ALL", key, List.of(), List.of(), List.of(),
                        null, null, null, shelf, null, sort, size, offset).stream()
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
                null, null, null, shelf, null, "DEFAULT", 4, 0);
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
