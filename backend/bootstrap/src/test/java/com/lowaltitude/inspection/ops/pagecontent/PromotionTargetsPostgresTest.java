package com.lowaltitude.inspection.ops.pagecontent;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import com.lowaltitude.inspection.content.infrastructure.persistence.PromotionTargetMapper;
import com.lowaltitude.inspection.infrastructure.persistence.PostgresUuidTypeHandler;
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
import org.springframework.mock.env.MockEnvironment;

/** Runs the actual MyBatis selectors against a migrated independent DB. Each test rolls back. */
@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL", matches = ".+")
class PromotionTargetsPostgresTest {
    private static final String CITY = "990251";
    private static final String OTHER = "990252";
    private static final Instant NOW = Instant.parse("2030-07-10T15:30:00Z"); // 23:30 in Beijing
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);
    private static final String PUBLIC_IMAGE = "https://assets.example.org/products/photo.webp";
    private static final String SEED_IMAGE = "/api/v1/dev-media/images/preview/robot-kit.jpg";

    private SqlSession session;
    private Connection db;
    private PromotionTargets targets;
    private UUID organization;

    @BeforeEach
    void prepare() throws SQLException {
        var source = new UnpooledDataSource("org.postgresql.Driver", System.getenv("INSPECTION_E2E_JDBC_URL"),
                System.getenv("INSPECTION_E2E_DB_USER"), System.getenv("INSPECTION_E2E_DB_PASSWORD"));
        var config = new Configuration(new Environment("promotion-target", new JdbcTransactionFactory(), source));
        config.getTypeHandlerRegistry().register(PostgresUuidTypeHandler.class);
        config.addMapper(PromotionTargetMapper.class);
        session = new SqlSessionFactoryBuilder().build(config).openSession(false);
        db = session.getConnection();
        try (var check = db.createStatement(); var rows = check.executeQuery("SELECT current_database()")) {
            rows.next();
            assertThat(rows.getString(1)).matches("inspection_e2e(_[a-z0-9_]+)?");
        }
        var dev = new MockEnvironment();
        dev.setActiveProfiles("dev");
        targets = new PromotionTargets(session.getMapper(PromotionTargetMapper.class), CLOCK, dev);
        write("""
                INSERT INTO platform_city(city_code, city_name, city_pinyin, city_initials, province_code,
                    province_name, province_pinyin, province_initials, service_status)
                SELECT code, '轮播测试城市', 'lunbo', 'lb', '990000', '测试省', 'ceshi', 'cs', 'OPEN'
                FROM (VALUES (CAST(? AS varchar)), (CAST(? AS varchar))) cities(code)
                ON CONFLICT (city_code) DO UPDATE SET status = 'ACTIVE', service_status = 'OPEN'
                """, CITY, OTHER);
        organization = UUID.randomUUID();
        write("""
                INSERT INTO identity_organization(id, organization_code, organization_name, organization_type)
                VALUES (?, ?, '轮播选择测试机构', 'PROVIDER')
                """, organization, organization.toString());
    }

    @Test
    void openingAndClosingACitySwitchesTheEligibleOffersCategoriesAndChannels() throws SQLException {
        setCityStatus("CLOSED");
        // A migrated test environment may already carry nationally shipped supplies for this category.
        var originalNationwideCategory = targets.find(CITY, "CATEGORY", "COURSE");
        setCityStatus("OPEN");
        var product = UUID.randomUUID();
        var sku = UUID.randomUUID();
        String name = "编程课程-" + product.toString().substring(0, 8);
        write("""
                INSERT INTO mall_product(id, category, name, sale_mode, status)
                VALUES (?, 'COURSE', ?, 'BUY', 'PUBLISHED')
                """, product, name);
        write("INSERT INTO mall_sku(id, product_id, name) VALUES (?, ?, '标准')", sku, product);
        write("""
                INSERT INTO mall_offer(sku_id, merchant_id, merchant_kind, city_code, price_amount_minor,
                                       pickup_point, express_available, stock_quantity)
                VALUES (?, ?, 'LOCAL_STORE', ?, 990, '自提点', false, 1)
                """, sku, organization, CITY);
        var local = targets.find(CITY, "PRODUCT", product.toString());
        assertThat(local).isNotNull();
        assertThat(targets.search(CITY, "CHANNEL", null)).extracting(PromotionTargets.Option::id)
                .containsExactly("MALL", "SERVICE", "ACTIVITY", "EXPERIENCE");
        assertThat(targets.find(CITY, "CATEGORY", "COURSE")).isNotNull();
        var openScope = targets.cityScope(CITY);
        assertThat(openScope.selectable()).isTrue();
        assertThat(openScope.localServicesOpen()).isTrue();
        assertThat(targets.findAt(openScope, "PRODUCT", product.toString(), NOW)).isEqualTo(local);
        for (var closedStatus : java.util.List.of("PREPARING", "CLOSED")) {
            setCityStatus(closedStatus);
            assertThat(targets.localServicesOpen(CITY)).isFalse();
            assertThat(targets.find(CITY, "PRODUCT", product.toString())).isNull();
            assertThat(targets.search(CITY, "PRODUCT", name)).isEmpty();
            assertThat(targets.find(CITY, "CATEGORY", "COURSE")).isEqualTo(originalNationwideCategory);
            assertThat(targets.search(CITY, "CHANNEL", null)).extracting(PromotionTargets.Option::id)
                    .containsExactly("MALL", "EXPERIENCE");
        }
        write("UPDATE mall_offer SET express_available = true WHERE sku_id = ?", sku);
        assertThat(targets.find(CITY, "PRODUCT", product.toString())).isNull(); // restricted to this city
        write("UPDATE mall_offer SET city_code = NULL, express_available = false WHERE sku_id = ?", sku);
        assertThat(targets.find(CITY, "PRODUCT", product.toString())).isNull(); // no nationwide delivery
        write("UPDATE mall_offer SET express_available = true WHERE sku_id = ?", sku);
        assertThat(targets.search(CITY, "PRODUCT", name)).containsExactly(local);
        assertThat(targets.search(CITY, "CATEGORY", "课程")).extracting(PromotionTargets.Option::id)
                .containsExactly("COURSE");
        write("UPDATE mall_offer SET city_code = ?, express_available = false WHERE sku_id = ?", CITY, sku);
        setCityStatus("OPEN");
        assertThat(targets.find(CITY, "PRODUCT", product.toString())).isEqualTo(local);
        assertThat(targets.find(CITY, "CHANNEL", "SERVICE")).isNotNull();
        write("UPDATE platform_city SET status = 'INACTIVE' WHERE city_code = ?", CITY);
        assertThat(targets.cityScope(CITY).selectable()).isFalse();
        assertThat(targets.search(CITY, "CHANNEL", null)).isEmpty();
        assertThat(targets.find(CITY, "PRODUCT", product.toString())).isNull();
        assertThat(targets.search("ABSENT99", "CHANNEL", null)).isEmpty();
    }

    @AfterEach
    void rollback() {
        if (session != null) {
            try {
                session.rollback(true);
            } finally {
                session.close();
            }
        }
    }

    @Test
    void productsAndCategoriesRespectTheCitySupplyStockQualificationAndBusinessCover() throws Exception {
        var product = UUID.randomUUID();
        var sku = UUID.randomUUID();
        String name = "工具包_%" + product.toString().substring(0, 8);
        write("""
                INSERT INTO mall_product(id, category, name, sale_mode, status, cover_url)
                VALUES (?, 'PARTS', ?, 'BUY', 'PUBLISHED', ?)
                """, product, name, PUBLIC_IMAGE);
        write("INSERT INTO mall_sku(id, product_id, name) VALUES (?, ?, '标准')", sku, product);
        write("""
                INSERT INTO mall_offer(sku_id, merchant_id, merchant_kind, city_code, price_amount_minor,
                                       pickup_point, express_available, stock_quantity)
                VALUES (?, ?, 'LOCAL_STORE', ?, 700, '东门', false, 1)
                """, sku, organization, CITY);
        var offer = targets.find(CITY, "PRODUCT", product.toString());
        assertThat(offer).isEqualTo(new PromotionTargets.Option(product.toString(), name, PUBLIC_IMAGE, "标价购买"));
        assertThat(targets.search(CITY, "PRODUCT", name)).containsExactly(offer);
        assertThat(targets.find(CITY, "CATEGORY", "PARTS")).isNotNull();
        assertThat(targets.find(OTHER, "PRODUCT", product.toString())).isNull();
        write("UPDATE mall_offer SET stock_quantity = 0 WHERE sku_id = ?", sku);
        assertThat(targets.find(CITY, "PRODUCT", product.toString())).isNull();
        write("UPDATE mall_offer SET city_code = NULL, express_available = true, stock_quantity = 1 WHERE sku_id = ?", sku);
        assertThat(targets.find(OTHER, "PRODUCT", product.toString())).isEqualTo(offer);
        write("UPDATE mall_offer SET express_available = false WHERE sku_id = ?", sku);
        assertThat(targets.search(CITY, "PRODUCT", name)).isEmpty();
        write("UPDATE mall_product SET sale_mode = 'INQUIRY', cover_url = ? WHERE id = ?", SEED_IMAGE, product);
        write("UPDATE mall_offer SET city_code = ?, stock_quantity = NULL WHERE sku_id = ?", CITY, sku);
        assertThat(targets.find(CITY, "PRODUCT", product.toString()))
                .isEqualTo(new PromotionTargets.Option(product.toString(), name, SEED_IMAGE, "可询价"));
        var publicTargets = new PromotionTargets(session.getMapper(PromotionTargetMapper.class), CLOCK, new MockEnvironment());
        assertThat(publicTargets.find(CITY, "PRODUCT", product.toString()).imageUrl()).isNull();
        write("UPDATE identity_organization SET listing_suspended = true WHERE id = ?", organization);
        assertThat(targets.find(CITY, "PRODUCT", product.toString())).isNull();
    }

    @Test
    void expiredFullUnlistedAndUncollectableActivitiesAreUnavailable() throws Exception {
        var activity = UUID.randomUUID();
        var slot = UUID.randomUUID();
        write("""
                INSERT INTO activity(id, organizer_id, city_code, type, title, venue_name, venue_address, price_mode, status)
                VALUES (?, ?, ?, 'STUDY_TOUR', '机器人研学', '馆', '街1号', 'FREE', 'PUBLISHED')
                """, activity, organization, CITY);
        assertThat(targets.find(CITY, "ACTIVITY", activity.toString())).isNull();
        write("""
                INSERT INTO activity_session(id, activity_id, starts_at, enrollment_closes_at, capacity)
                VALUES (?, ?, '2030-07-12 09:00+08', '2030-07-11 11:00+08', 2)
                """, slot, activity);
        var info = targets.find(CITY, "ACTIVITY", activity.toString());
        assertThat(info).isEqualTo(new PromotionTargets.Option(activity.toString(), "机器人研学", null, "研学报名"));
        assertThat(targets.search(CITY, "ACTIVITY", "研学")).contains(info);
        assertLocalOnly("ACTIVITY", info);
        assertThat(targets.find(OTHER, "ACTIVITY", activity.toString())).isNull();
        var deadline = Instant.parse("2030-07-11T03:00:00Z");
        assertThat(targets.findAt(CITY, "ACTIVITY", activity.toString(), deadline)).isNull();
        assertThat(targets.searchAt(CITY, "ACTIVITY", "研学", deadline)).doesNotContain(info);
        write("UPDATE activity_session SET enrolled_count = capacity WHERE id = ?", slot);
        assertThat(targets.find(CITY, "ACTIVITY", activity.toString())).isNull();
        write("UPDATE activity_session SET enrolled_count = 0, sale_status = 'STOPPED' WHERE id = ?", slot);
        assertThat(targets.search(CITY, "ACTIVITY", "研学")).doesNotContain(info);
        write("UPDATE activity_session SET sale_status = 'ON_SALE' WHERE id = ?", slot);
        write("UPDATE activity SET price_mode = 'PER_PERSON', price_amount_minor = 800 WHERE id = ?", activity);
        assertThat(targets.find(CITY, "ACTIVITY", activity.toString())).isNull();
        enableCollection();
        assertThat(targets.find(CITY, "ACTIVITY", activity.toString())).isEqualTo(info);
        write("UPDATE activity SET status = 'OFFLINE' WHERE id = ?", activity);
        assertThat(targets.find(CITY, "ACTIVITY", activity.toString())).isNull();
    }

    @Test
    void venueEligibilityUsesTheSevenBeijingDatesShownByTheBookingPage() throws Exception {
        var venue = UUID.randomUUID();
        var project = UUID.randomUUID();
        var slot = UUID.randomUUID();
        write("INSERT INTO venue(id, operator_id, city_code, name, address, status) VALUES (?, ?, ?, '接待中心', '街1号', 'PUBLISHED')",
                venue, organization, CITY);
        write("""
                INSERT INTO venue_project(id, venue_id, name, duration_minutes, capacity, price_amount_minor)
                VALUES (?, ?, '真机体验', 30, 4, 0)
                """, project, venue);
        write("""
                INSERT INTO venue_session(id, project_id, starts_at, ends_at, capacity)
                VALUES (?, ?, '2030-07-17 00:00+08', '2030-07-17 00:30+08', 4)
                """, slot, project);
        assertThat(targets.find(CITY, "VENUE", venue.toString())).isNull();
        var nextBeijingDate = Instant.parse("2030-07-10T16:00:00Z");
        var scheduled = targets.findAt(CITY, "VENUE", venue.toString(), nextBeijingDate);
        assertThat(scheduled).isNotNull();
        assertThat(targets.search(CITY, "VENUE", "接待")).doesNotContain(scheduled);
        assertThat(targets.searchAt(CITY, "VENUE", "接待", nextBeijingDate)).contains(scheduled);
        write("UPDATE venue_session SET starts_at = '2030-07-16 23:59+08' WHERE id = ?", slot);
        var option = targets.find(CITY, "VENUE", venue.toString());
        assertThat(option).isEqualTo(new PromotionTargets.Option(venue.toString(), "接待中心", null, "到馆预约"));
        assertThat(targets.search(CITY, "VENUE", "接待")).contains(option);
        assertLocalOnly("VENUE", option);
        assertThat(targets.find(OTHER, "VENUE", venue.toString())).isNull();
        write("UPDATE venue_project SET price_amount_minor = 300 WHERE id = ?", project);
        assertThat(targets.find(CITY, "VENUE", venue.toString())).isNull();
        enableCollection();
        assertThat(targets.find(CITY, "VENUE", venue.toString())).isEqualTo(option);
        write("UPDATE venue_session SET booked_count = capacity WHERE id = ?", slot);
        assertThat(targets.find(CITY, "VENUE", venue.toString())).isNull();
        write("UPDATE venue_session SET booked_count = 0 WHERE id = ?", slot);
        write("UPDATE venue SET status = 'OFFLINE' WHERE id = ?", venue);
        assertThat(targets.find(CITY, "VENUE", venue.toString())).isNull();
    }

    @Test
    void inspectionAndProfessionalServicesFollowPublicCoverageAndSuspension() throws Exception {
        var inspection = UUID.randomUUID();
        var otherService = UUID.randomUUID();
        write("""
                INSERT INTO inspection_service(id, provider_id, title, city_code, status, service_no, category_code,
                    category_name, summary, price_mode, currency, availability, primary_action, cover_url)
                VALUES (?, ?, '园区巡检', ?, 'ACTIVE', ?, 'PARK', '园区', '场地巡检',
                        'PROJECT_QUOTE', 'CNY', 'AVAILABLE', 'REQUEST_QUOTE', ?)
                """, inspection, organization, CITY, "pt-" + inspection, PUBLIC_IMAGE);
        write("INSERT INTO inspection_service_city(service_id, city_code) VALUES (?, ?)", inspection, CITY);
        assertThat(targets.find(CITY, "INSPECTION", inspection.toString())).isNull();
        write("INSERT INTO inspection_service_booking_item(service_id, item_code, item_label) VALUES (?, 'BASIC', '现场')", inspection);
        write("""
                INSERT INTO pro_service(id, provider_id, type, category_code, title, summary, price_mode)
                VALUES (?, ?, 'MAINTENANCE', 'ROBOT', '机器人保养', '到店保养', 'PROJECT')
                """, otherService, organization);
        write("INSERT INTO pro_service_city(service_id, city_code) VALUES (?, ?)", otherService, CITY);
        assertThat(targets.find(CITY, "INSPECTION", inspection.toString()))
                .isEqualTo(new PromotionTargets.Option(inspection.toString(), "园区巡检", PUBLIC_IMAGE, "巡检服务"));
        assertThat(targets.find(CITY, "PRO_SERVICE", otherService.toString()).detail()).isEqualTo("设备维护");
        assertLocalOnly("INSPECTION", targets.find(CITY, "INSPECTION", inspection.toString()));
        assertLocalOnly("PRO_SERVICE", targets.find(CITY, "PRO_SERVICE", otherService.toString()));
        assertThat(targets.find(OTHER, "PRO_SERVICE", otherService.toString())).isNull();
        assertThat(targets.find(OTHER, "INSPECTION", inspection.toString())).isNull();
        write("UPDATE identity_organization SET listing_suspended = true WHERE id = ?", organization);
        assertThat(targets.find(CITY, "INSPECTION", inspection.toString())).isNull();
        assertThat(targets.find(CITY, "PRO_SERVICE", otherService.toString())).isNull();
        assertThat(targets.find(CITY, "CHANNEL", "MALL").name()).isEqualTo("商城");
        assertThat(targets.search(CITY, "CHANNEL", "体验")).extracting(PromotionTargets.Option::id).containsExactly("EXPERIENCE");
        assertThat(targets.find(CITY, "CATEGORY", "NONEXISTENT")).isNull();
        assertThat(targets.find(CITY, "PRODUCT", "1-2-3-4-5")).isNull();
    }

    private void enableCollection() throws SQLException {
        write("INSERT INTO trade_merchant_account(organization_id, sub_mchid) VALUES (?, '9876543219')", organization);
    }

    private void assertLocalOnly(String type, PromotionTargets.Option option) throws SQLException {
        setCityStatus("PREPARING");
        assertThat(targets.find(CITY, type, option.id())).isNull();
        assertThat(targets.search(CITY, type, option.name())).isEmpty();
        setCityStatus("OPEN");
        assertThat(targets.find(CITY, type, option.id())).isEqualTo(option);
    }

    private void setCityStatus(String state) throws SQLException {
        write("UPDATE platform_city SET service_status = ? WHERE city_code = ?", state, CITY);
    }

    private void write(String sql, Object... parameters) throws SQLException {
        try (var statement = db.prepareStatement(sql)) {
            for (int i = 0; i < parameters.length; i++) statement.setObject(i + 1, parameters[i]);
            statement.executeUpdate();
        }
        session.clearCache();
    }
}
