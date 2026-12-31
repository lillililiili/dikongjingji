package com.lowaltitude.inspection.mall.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.mall.application.MallOpsException.Error;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsIntroBlockView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsPackItemView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsSpecView;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.OfferFields;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.OfferRow;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.ProductRow;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.SkuRow;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** 运营端“商品与供给”的规则（S3-1）。mapper 是 Mockito 替身；SQL 本身在开发环境联调过。 */
class MallCatalogOpsServiceTest {

    private static final UUID PRODUCT = UUID.fromString("c2000000-0000-4000-8000-000000000101");
    private static final UUID SKU = UUID.fromString("c3000000-0000-4000-8000-000000000101");
    private static final UUID OFFER = UUID.fromString("c4000000-0000-4000-8000-000000000001");
    private static final UUID MERCHANT = UUID.fromString("c1000000-0000-4000-8000-000000000001");
    private static final OffsetDateTime AT = OffsetDateTime.parse("2026-11-23T02:00:00Z");
    private static final MallCatalogOpsService.Operator OPERATOR =
            new MallCatalogOpsService.Operator(UUID.randomUUID(), "平台运营（示例）");
    private static final String CONTROLLED = "http://127.0.0.1:18420/api/v1/mall/media/products/x.jpg";

    private final MallCatalogOpsMapper mapper = mock(MallCatalogOpsMapper.class);
    private boolean collecting = true;
    private final MallOpsPorts.MediaStore media = new MallOpsPorts.MediaStore() {
        @Override
        public void put(String key, byte[] content, String contentType) {
        }

        @Override
        public String publicUrl(String key) {
            return "http://127.0.0.1:18420/api/v1/mall/media/" + key;
        }

        @Override
        public boolean isControlled(String url) {
            return url.startsWith("http://127.0.0.1:18420/api/v1/mall/media/");
        }
    };
    private final java.util.Set<UUID> suspended = new java.util.HashSet<>();
    private final MallCatalogOpsService service = new MallCatalogOpsService(mapper,
            city -> "370500".equals(city) ? Optional.of("东营市") : Optional.empty(),
            new MallOpsPorts.Merchants() {
                @Override
                public Optional<String> activeProviderName(UUID organization) {
                    return MERCHANT.equals(organization) ? Optional.of("示例机器人商家") : Optional.empty();
                }

                @Override
                public boolean listingSuspended(UUID organization) {
                    return suspended.contains(organization);
                }
            },
            organization -> collecting, media, Clock.fixed(Instant.parse("2026-11-23T02:00:00Z"), ZoneOffset.UTC));

    private static ProductRow product(String saleMode, String status, String summary) {
        return new ProductRow(PRODUCT, "ROBOT", "编程机器人探索套装", summary, null, saleMode, null, 0, status, AT, AT, 3,
                null, null, null, !"PUBLISHED".equals(status), null, null, "", null, null);
    }

    private static OfferRow offer(String status, Long price, String unit) {
        return new OfferRow(OFFER, SKU, "标准套装", MERCHANT, "示例机器人商家", "FACTORY_DIRECT", "370500", price, unit,
                12, true, 0, null, null, null, null, status, AT, 2, null, "INQUIRY", null);
    }

    private void given(ProductRow product, List<SkuRow> skus, List<OfferRow> offers) {
        when(mapper.lockProduct(PRODUCT)).thenReturn(PRODUCT);
        when(mapper.findProduct(PRODUCT)).thenReturn(product);
        when(mapper.findSkus(PRODUCT)).thenReturn(skus);
        when(mapper.findOffers(PRODUCT)).thenReturn(offers);
        when(mapper.findOffer(PRODUCT, OFFER)).thenReturn(offers.isEmpty() ? null : offers.getFirst());
    }

    private static SkuRow sku(String status) {
        return new SkuRow(SKU, PRODUCT, "标准套装", 10, status, 1);
    }

    private static MallCatalogOpsService.OfferDraft draft(Long price, String unit, boolean express, String pickup) {
        return new MallCatalogOpsService.OfferDraft(SKU, MERCHANT, "FACTORY_DIRECT", "370500", price, unit, 12, express,
                0L, pickup, null, null, null, "INQUIRY", null, null);
    }

    private static void assertRejected(Runnable call, Error error) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(MallOpsException.class,
                rejected -> assertThat(rejected.error()).isEqualTo(error));
    }

    // ---- 上下架 ----

    @Test
    void publishingNeedsASummaryAnActiveSpecAndAnActiveOffer() {
        given(product("BUY", "DRAFT", null), List.of(sku("DISABLED")), List.of(offer("ACTIVE", 129900L, "ITEM")));

        assertThatThrownBy(() -> service.changeStatus(PRODUCT, "PUBLISH", 3, OPERATOR))
                .isInstanceOfSatisfying(MallOpsException.class, rejected -> {
                    assertThat(rejected.error()).isEqualTo(Error.PRODUCT_INCOMPLETE);
                    // 规格停用了，它下面的供给也不算。
                    assertThat(rejected.blockers()).containsExactly("SUMMARY_MISSING", "NO_ACTIVE_SKU", "NO_ACTIVE_OFFER");
                });
        verify(mapper, never()).updateProductStatus(any(), anyString(), anyInt(), any());
    }

    @Test
    void publishAndUnpublishAreRecordedAndRepeatsAreRefused() {
        given(product("BUY", "DRAFT", "一句话"), List.of(sku("ACTIVE")), List.of(offer("ACTIVE", 129900L, "ITEM")));
        when(mapper.updateProductStatus(PRODUCT, "PUBLISHED", 3, AT)).thenReturn(1);

        service.changeStatus(PRODUCT, "PUBLISH", 3, OPERATOR);

        verify(mapper).insertOperation(eq(PRODUCT), eq("PRODUCT_PUBLISH"), anyString(), eq(OPERATOR.accountId()),
                eq("平台运营（示例）"), eq(AT));
        assertRejected(() -> service.changeStatus(PRODUCT, "PUBLISH", 2, OPERATOR), Error.VERSION_CONFLICT);
        assertRejected(() -> service.changeStatus(PRODUCT, "UNPUBLISH", 3, OPERATOR), Error.STATUS_UNCHANGED);
    }

    // 身份 V013：平台运营代上架也一样，资质没审核通过的商家不能上架；别家合格的商家不受牵连。
    @Test
    void onlyDraftsAndOfflineProductsCanBeDeletedAndTheDeletionIsRecorded() {
        given(product("RENT", "DRAFT", null), List.of(), List.of());
        when(mapper.deleteDraft(PRODUCT, 3, AT)).thenReturn(1);
        assertRejected(() -> service.deleteDraft(PRODUCT, 3, OPERATOR, MERCHANT), Error.NOT_FOUND);
        assertRejected(() -> service.deleteDraft(PRODUCT, 2, OPERATOR, null), Error.VERSION_CONFLICT);
        service.deleteDraft(PRODUCT, 3, OPERATOR, null);
        verify(mapper).insertOperation(eq(PRODUCT), eq("PRODUCT_DELETE"), eq("删除草稿“编程机器人探索套装”"),
                eq(OPERATOR.accountId()), anyString(), eq(AT));

        given(product("RENT", "OFFLINE", "一句话"), List.of(), List.of());
        service.deleteDraft(PRODUCT, 3, OPERATOR, null);
        verify(mapper).insertOperation(eq(PRODUCT), eq("PRODUCT_DELETE"), eq("删除商品“编程机器人探索套装”"),
                eq(OPERATOR.accountId()), anyString(), eq(AT));

        given(product("RENT", "PUBLISHED", "一句话"), List.of(), List.of());
        assertRejected(() -> service.deleteDraft(PRODUCT, 3, OPERATOR, null), Error.PRODUCT_NOT_DELETABLE);

        when(mapper.lockProduct(PRODUCT)).thenReturn(null);
        assertRejected(() -> service.deleteDraft(PRODUCT, 3, OPERATOR, null), Error.NOT_FOUND);
    }

    @Test
    void deletesDisabledSkusAndOffersAndBlocksActiveOrReferencedOnes() {
        given(product("BUY", "OFFLINE", "一句话"), List.of(sku("ACTIVE")), List.of(offer("ACTIVE", 129900L, "ITEM")));
        assertRejected(() -> service.deleteSku(PRODUCT, SKU, 1, OPERATOR), Error.SKU_NOT_DELETABLE);
        assertRejected(() -> service.deleteOffer(PRODUCT, OFFER, 2, OPERATOR), Error.OFFER_NOT_DELETABLE);

        given(product("BUY", "OFFLINE", "一句话"), List.of(sku("DISABLED")), List.of(offer("DISABLED", 129900L, "ITEM")));
        assertRejected(() -> service.deleteOffer(PRODUCT, OFFER, 1, OPERATOR), Error.VERSION_CONFLICT);
        when(mapper.softDeleteOffer(OFFER, 2, AT)).thenReturn(0, 1);
        assertRejected(() -> service.deleteOffer(PRODUCT, OFFER, 2, OPERATOR), Error.OFFER_NOT_DELETABLE);
        service.deleteOffer(PRODUCT, OFFER, 2, OPERATOR);
        verify(mapper).clearGifts(OFFER);
        verify(mapper).insertOperation(eq(PRODUCT), eq("OFFER_DELETE"), anyString(), eq(OPERATOR.accountId()),
                anyString(), eq(AT));

        when(mapper.softDeleteSku(PRODUCT, SKU, 1, AT)).thenReturn(0, 1);
        assertRejected(() -> service.deleteSku(PRODUCT, SKU, 1, OPERATOR), Error.SKU_NOT_DELETABLE);
        service.deleteSku(PRODUCT, SKU, 1, OPERATOR);
        verify(mapper).insertOperation(eq(PRODUCT), eq("SKU_DELETE"), eq("删除规格“标准套装”"),
                eq(OPERATOR.accountId()), anyString(), eq(AT));
    }

    @Test
    void aProductNeedsAtLeastOneSellerWhoseQualificationIsNotPending() {
        suspended.add(MERCHANT);
        given(product("BUY", "DRAFT", "一句话"), List.of(sku("ACTIVE")), List.of(offer("ACTIVE", 129900L, "ITEM")));
        when(mapper.updateProductStatus(PRODUCT, "PUBLISHED", 3, AT)).thenReturn(1);

        assertRejected(() -> service.changeStatus(PRODUCT, "PUBLISH", 3, OPERATOR), Error.MERCHANT_NOT_QUALIFIED);
        verify(mapper, never()).updateProductStatus(any(), anyString(), anyInt(), any());

        OfferRow other = new OfferRow(UUID.randomUUID(), SKU, "标准套装", UUID.randomUUID(), "另一家", "FACTORY_DIRECT",
                "370500", 129900L, "ITEM", 12, true, 0, null, null, null, null, "ACTIVE", AT, 2, null, "INQUIRY", null);
        given(product("BUY", "DRAFT", "一句话"), List.of(sku("ACTIVE")),
                List.of(offer("ACTIVE", 129900L, "ITEM"), other));
        service.changeStatus(PRODUCT, "PUBLISH", 3, OPERATOR);
        verify(mapper).updateProductStatus(PRODUCT, "PUBLISHED", 3, AT);
    }

    // 身份 V013：商品已上架时，被挂起的商家不能再启用供给；草稿里可以先准备。
    @Test
    void aSuspendedSellerCannotActivateAnOfferOfAPublishedProduct() {
        suspended.add(MERCHANT);
        given(product("BUY", "PUBLISHED", "一句话"), List.of(sku("ACTIVE")), List.of(offer("DISABLED", 129900L, "ITEM")));
        when(mapper.updateOfferStatus(OFFER, "ACTIVE", 2, AT)).thenReturn(1);

        assertRejected(() -> service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR),
                Error.MERCHANT_NOT_QUALIFIED);

        given(product("BUY", "DRAFT", "一句话"), List.of(sku("ACTIVE")), List.of(offer("DISABLED", 129900L, "ITEM")));
        service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR);
        verify(mapper).updateOfferStatus(OFFER, "ACTIVE", 2, AT);
        verify(mapper, never()).clearGifts(any());
    }

    // ---- 供给 ----

    @Test
    void offersFollowTheSaleModeAndNeedAPickupPointWithoutExpress() {
        given(product("BUY", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        UUID key = UUID.randomUUID();

        assertThatThrownBy(() -> service.createOffer(PRODUCT, key, draft(100L, "DAY", true, null), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.createOffer(PRODUCT, key, draft(100L, "ITEM", false, " "), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        assertRejected(() -> service.createOffer(PRODUCT, key, new MallCatalogOpsService.OfferDraft(SKU, MERCHANT,
                "FACTORY_DIRECT", "999999", 100L, "ITEM", null, true, 0L, null, null, null, null, "INQUIRY", null, null), OPERATOR),
                Error.CITY_UNKNOWN);
        assertRejected(() -> service.createOffer(PRODUCT, key, new MallCatalogOpsService.OfferDraft(SKU,
                UUID.randomUUID(), "FACTORY_DIRECT", null, 100L, "ITEM", null, true, 0L, null, null, null, null, "INQUIRY", null, null),
                OPERATOR), Error.MERCHANT_UNKNOWN);

        given(product("INQUIRY", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        assertThatThrownBy(() -> service.createOffer(PRODUCT, key, draft(100L, "ITEM", true, null), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        given(product("RENT", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        assertThatThrownBy(() -> service.createOffer(PRODUCT, key, draft(100L, "ITEM", true, null), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        verify(mapper, never()).insertOffer(any(), any(), any(), any(), any());
    }

    @Test
    void aNewOfferStartsDisabledAndADuplicateIsRefused() {
        given(product("BUY", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        UUID key = UUID.randomUUID();
        when(mapper.countSameOffer(SKU, MERCHANT, "370500", null)).thenReturn(0, 1);
        when(mapper.insertOffer(eq(SKU), eq(MERCHANT), any(), eq(key), eq(AT))).thenReturn(OFFER);

        assertThat(service.createOffer(PRODUCT, key, draft(129900L, "ITEM", true, null), OPERATOR).created()).isTrue();
        assertRejected(() -> service.createOffer(PRODUCT, UUID.randomUUID(), draft(129900L, "ITEM", true, null),
                OPERATOR), Error.OFFER_DUPLICATE);
        ArgumentCaptor<OfferFields> fields = ArgumentCaptor.forClass(OfferFields.class);
        verify(mapper).insertOffer(eq(SKU), eq(MERCHANT), fields.capture(), eq(key), eq(AT));
        assertThat(fields.getValue().stockQuantity()).isEqualTo(12);
        verify(mapper).insertOperation(eq(PRODUCT), eq("OFFER_CREATE"), anyString(), any(), any(), eq(AT));

        UUID otherMerchant = UUID.randomUUID();
        ProductRow merchantOwned = new ProductRow(PRODUCT, "ROBOT", "编程机器人探索套装", null, null, "BUY", null, 10,
                "DRAFT", AT, AT, 3, UUID.randomUUID(), MERCHANT, "示例机器人商家", true, null, null, "", null, null);
        given(merchantOwned, List.of(sku("ACTIVE")), List.of());
        assertRejected(() -> service.createOffer(PRODUCT, UUID.randomUUID(), new MallCatalogOpsService.OfferDraft(
                SKU, otherMerchant, "LOCAL_STORE", "370500", 129900L, "ITEM", 5, true, 0L, null, null, null, null, "INQUIRY", null, null),
                OPERATOR), Error.OFFER_OWNER_MISMATCH);
    }

    @Test
    void activatingNeedsAnActiveSpecAPriceAndForPricedPurchasesACollectingMerchant() {
        given(product("BUY", "DRAFT", null), List.of(sku("ACTIVE")), List.of(offer("DISABLED", null, "ITEM")));
        assertRejected(() -> service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR), Error.OFFER_INCOMPLETE);

        given(product("BUY", "DRAFT", null), List.of(sku("ACTIVE")), List.of(offer("DISABLED", 0L, "ITEM")));
        assertRejected(() -> service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR), Error.OFFER_INCOMPLETE);
        assertThatThrownBy(() -> service.createOffer(PRODUCT, UUID.randomUUID(), draft(0L, "ITEM", true, null), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("price is invalid");

        given(product("BUY", "DRAFT", null), List.of(sku("DISABLED")), List.of(offer("DISABLED", 100L, "ITEM")));
        assertRejected(() -> service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR), Error.OFFER_INCOMPLETE);

        collecting = false;
        given(product("BUY", "DRAFT", null), List.of(sku("ACTIVE")), List.of(offer("DISABLED", 100L, "ITEM")));
        assertRejected(() -> service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR),
                Error.MERCHANT_NOT_COLLECTING);

        // 直接租赁必须能收款，原来的询价租赁仍可先上架。
        given(product("RENT", "DRAFT", null), List.of(sku("ACTIVE")), List.of(new OfferRow(
                OFFER, SKU, "标准套装", MERCHANT, "示例机器人商家", "FACTORY_DIRECT",
                "370500", 38000L, "DAY", 1, true, 0, null, null, null, null, "DISABLED", AT, 2, null, "DIRECT", null)));
        assertRejected(() -> service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR),
                Error.MERCHANT_NOT_COLLECTING);

        given(product("RENT", "DRAFT", null), List.of(sku("ACTIVE")), List.of(offer("DISABLED", 38000L, "DAY")));
        when(mapper.updateOfferStatus(OFFER, "ACTIVE", 2, AT)).thenReturn(1);
        service.changeOfferStatus(PRODUCT, OFFER, "ACTIVATE", 2, OPERATOR);
        verify(mapper).insertOperation(eq(PRODUCT), eq("OFFER_ACTIVATE"), anyString(), any(), any(), eq(AT));
    }

    @Test
    void directRentalRequiresDailyPricingAndCapacityWithNoExtraShipping() {
        given(product("RENT", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        for (var invalid : List.of(
                directRentalDraft("DAY", null, 0L),
                directRentalDraft("HALF_DAY", 1, 0L),
                directRentalDraft("DAY", 1, 100L))) {
            assertThatThrownBy(() -> service.createOffer(PRODUCT, UUID.randomUUID(), invalid, OPERATOR))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("直接租赁");
        }
    }

    private static MallCatalogOpsService.OfferDraft directRentalDraft(String unit, Integer stock, long shipping) {
        return new MallCatalogOpsService.OfferDraft(SKU, MERCHANT, "LOCAL_STORE", "370500", 38000L, unit,
                stock, true, shipping, null, null, null, null, "DIRECT", null, null);
    }

    private static MallCatalogOpsService.OfferDraft withDeposit(String unit, String mode, Long amount) {
        return new MallCatalogOpsService.OfferDraft(SKU, MERCHANT, "FACTORY_DIRECT", "370500", 18000L, unit,
                12, true, 0L, null, null, null, null, mode, new MallCatalogOpsService.RentalDeposit(amount), null);
    }

    @Test
    void directRentalCreatesASeparateDepositWithoutIncreasingTheDailyRent() {
        given(product("RENT", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        UUID key = UUID.randomUUID();
        when(mapper.insertOffer(eq(SKU), eq(MERCHANT), any(), eq(key), eq(AT))).thenReturn(OFFER);
        service.createOffer(PRODUCT, key, withDeposit("DAY", "DIRECT", 50007L), OPERATOR);

        var fields = ArgumentCaptor.forClass(OfferFields.class);
        verify(mapper).insertOffer(eq(SKU), eq(MERCHANT), fields.capture(), eq(key), eq(AT));
        assertThat(fields.getValue().rentalDepositMinor()).isEqualTo(50007L);
        assertThat(fields.getValue().priceAmountMinor()).isEqualTo(18000L);
        assertThat(fields.getValue().shippingFeeMinor()).isZero();
    }

    @Test
    void rentalEditsDistinguishOmittedDepositFromClearedFreeAndPricedDeposits() {
        var existing = new OfferRow(OFFER, SKU, "标准套装", MERCHANT, "示例机器人商家", "FACTORY_DIRECT",
                "370500", 18000L, "DAY", 12, true, 0, null, null, null, null, "ACTIVE", AT, 2, null, "INQUIRY", 50007L);
        given(product("RENT", "PUBLISHED", "一句话"), List.of(sku("ACTIVE")), List.of(existing));
        when(mapper.updateOffer(eq(OFFER), any(), eq(2), eq(AT))).thenReturn(1);

        var unchanged = service.updateOffer(PRODUCT, OFFER, draft(18000L, "DAY", true, null), 2, OPERATOR);
        assertThat(unchanged.offers().getFirst().rentalDepositMinor()).isEqualTo(50007L);
        service.updateOffer(PRODUCT, OFFER, withDeposit("DAY", "INQUIRY", null), 2, OPERATOR);
        service.updateOffer(PRODUCT, OFFER, withDeposit("DAY", "INQUIRY", 0L), 2, OPERATOR);
        service.updateOffer(PRODUCT, OFFER, withDeposit("DAY", "INQUIRY", 30000L), 2, OPERATOR);

        var fields = ArgumentCaptor.forClass(OfferFields.class);
        verify(mapper, times(4)).updateOffer(eq(OFFER), fields.capture(), eq(2), eq(AT));
        assertThat(fields.getAllValues()).extracting(OfferFields::rentalDepositMinor)
                .containsExactly(50007L, null, 0L, 30000L);
        assertThat(fields.getAllValues()).extracting(OfferFields::priceAmountMinor).containsOnly(18000L);
        verify(mapper, never()).insertOperation(eq(PRODUCT), eq("OFFER_PRICE_CHANGE"), anyString(), any(), any(), any());
    }

    @Test
    void rejectsOutOfRangeAndNonRentalDepositsBeforeSaving() {
        given(product("RENT", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        for (long invalid : List.of(-1L, 10_000_000_001L)) {
            assertThatThrownBy(() -> service.createOffer(PRODUCT, UUID.randomUUID(),
                    withDeposit("DAY", "INQUIRY", invalid), OPERATOR))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("押金");
        }
        given(product("BUY", "DRAFT", null), List.of(sku("ACTIVE")), List.of());
        assertThatThrownBy(() -> service.createOffer(PRODUCT, UUID.randomUUID(),
                withDeposit("ITEM", "INQUIRY", 0L), OPERATOR))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("押金");
        verify(mapper, never()).insertOffer(any(), any(), any(), any(), any());
    }

    @Test
    void aPriceChangeIsRecordedFromAndTo() {
        given(product("BUY", "PUBLISHED", "一句话"), List.of(sku("ACTIVE")), List.of(offer("ACTIVE", 129900L, "ITEM")));
        when(mapper.countSameOffer(SKU, MERCHANT, "370500", OFFER)).thenReturn(0);
        when(mapper.updateOffer(eq(OFFER), any(), eq(2), eq(AT))).thenReturn(1);

        service.updateOffer(PRODUCT, OFFER, draft(119950L, "ITEM", true, null), 2, OPERATOR);

        ArgumentCaptor<String> detail = ArgumentCaptor.forClass(String.class);
        verify(mapper).insertOperation(eq(PRODUCT), eq("OFFER_PRICE_CHANGE"), detail.capture(), any(), any(), eq(AT));
        assertThat(detail.getValue()).contains("¥1299 → ¥1199.50");
    }

    @Test
    void omittedGiftIdsArePreservedAndAnEmptyListClearsOnlyThisOffer() {
        given(product("BUY", "PUBLISHED", "一句话"), List.of(sku("ACTIVE")), List.of(offer("ACTIVE", 129900L, "ITEM")));
        when(mapper.updateOffer(eq(OFFER), any(), eq(2), eq(AT))).thenReturn(1);
        when(mapper.giftIds(OFFER)).thenReturn(List.of(UUID.randomUUID()));
        service.updateOffer(PRODUCT, OFFER, draft(129900L, "ITEM", true, null), 2, OPERATOR);
        verify(mapper, never()).clearGifts(any());
        service.updateOffer(PRODUCT, OFFER, withGifts(List.of()), 2, OPERATOR);
        verify(mapper).clearGifts(OFFER);
        verify(mapper, never()).insertGifts(any(), any());
    }

    @Test
    void newGiftsRequireTheOffersOwnListedOnlineCoursesAndCannotRepeat() {
        given(product("BUY", "PUBLISHED", "一句话"), List.of(sku("ACTIVE")), List.of(offer("ACTIVE", 129900L, "ITEM")));
        when(mapper.updateOffer(eq(OFFER), any(), eq(2), eq(AT))).thenReturn(1);
        UUID course = UUID.randomUUID();
        assertThatThrownBy(() -> service.updateOffer(PRODUCT, OFFER, withGifts(List.of(course, course)), 2, OPERATOR))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("不同");
        List<UUID> ids = List.of(course);
        assertThatThrownBy(() -> service.updateOffer(PRODUCT, OFFER, withGifts(ids), 2, OPERATOR))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("该商家");
        verify(mapper, never()).clearGifts(any());
        when(mapper.lockGiftCourses(MERCHANT, ids)).thenReturn(ids);
        service.updateOffer(PRODUCT, OFFER, withGifts(ids), 2, OPERATOR);
        verify(mapper).insertGifts(OFFER, ids);
    }

    private static MallCatalogOpsService.OfferDraft withGifts(List<UUID> ids) {
        return new MallCatalogOpsService.OfferDraft(null, null, "FACTORY_DIRECT", "370500", 129900L, "ITEM",
                12, true, 0L, null, null, null, null, "INQUIRY", null, ids);
    }

    @Test
    void archiveChecksVersionVisibilityAndReasonAndWritesAnAuditRecord() {
        given(product("BUY", "PUBLISHED", "在售"), List.of(), List.of());
        assertRejected(() -> service.archive(PRODUCT, "ARCHIVE", "下线", 3, OPERATOR), Error.STATUS_UNCHANGED);
        given(product("BUY", "OFFLINE", "已下架"), List.of(), List.of());
        assertRejected(() -> service.archive(PRODUCT, "ARCHIVE", "归档", 1, OPERATOR), Error.VERSION_CONFLICT);
        assertRejected(() -> service.archive(PRODUCT, "RESTORE", "恢复", 3, OPERATOR), Error.STATUS_UNCHANGED);
        assertThatThrownBy(() -> service.archive(PRODUCT, "ARCHIVE", " ", 3, OPERATOR))
                .isInstanceOf(IllegalArgumentException.class);
        when(mapper.setArchive(PRODUCT, 3, true, "资料整理", AT)).thenReturn(1);
        service.archive(PRODUCT, "ARCHIVE", "资料整理", 3, OPERATOR);
        verify(mapper).insertOperation(PRODUCT, "PRODUCT_ARCHIVE", "移入运营回收站，资料整理",
                OPERATOR.accountId(), OPERATOR.displayName(), AT);
        verify(mapper, never()).updateProductStatus(any(), anyString(), anyInt(), any());
    }

    @Test
    void legacyEditsKeepUnitsAndExplicitInputsNeverRepeatTheUnit() {
        given(product("BUY", "DRAFT", null), List.of(), List.of());
        when(mapper.findSpecs(PRODUCT)).thenReturn(List.of(new MallCatalogOpsMapper.SpecRow("载重", "20", "kg", false)));
        when(mapper.updateProduct(PRODUCT, "DRONE", "植保机", null, null, null, 0, 3, AT)).thenReturn(1);
        var draft = new MallCatalogOpsService.ProductDraft("DRONE", "植保机", null, null, null, null, List.of(),
                List.of(new OpsSpecView("载重", "20"), new OpsSpecView("航时", "15 分钟", "分钟", true)),
                List.of(), List.of(), List.of(), 3);
        service.update(PRODUCT, draft, OPERATOR);
        verify(mapper).insertSpec(PRODUCT, "载重", "20", "kg", false, 10, AT);
        verify(mapper).insertSpec(PRODUCT, "航时", "15", "分钟", true, 20, AT);
    }

    // ---- 资料 ----

    @Test
    void productDetailsAreValidatedAndImagesMustBeControlled() {
        given(product("BUY", "DRAFT", null), List.of(), List.of());
        MallCatalogOpsService.ProductDraft good = new MallCatalogOpsService.ProductDraft("ROBOT", "编程机器人", "一句话",
                CONTROLLED, "ONLINE_EXPERIENCE", 10, List.of("图形化编程", "避障练习"),
                List.of(new OpsSpecView("续航", "90 分钟")), List.of(new OpsPackItemView("主机", 1)),
                List.of("https://cdn.example.com/a.jpg"),
                List.of(new OpsIntroBlockView(OpsIntroBlockType.TEXT, "第一段\n第二行", null),
                        new OpsIntroBlockView(OpsIntroBlockType.IMAGE, null, CONTROLLED)), 3);
        when(mapper.updateProduct(PRODUCT, "ROBOT", "编程机器人", "一句话", CONTROLLED, "ONLINE_EXPERIENCE", 10, 3, AT))
                .thenReturn(1);

        service.update(PRODUCT, good, OPERATOR);

        verify(mapper).insertSellingPoint(PRODUCT, "图形化编程", 10, AT);
        verify(mapper).insertIntroBlock(PRODUCT, "IMAGE", null, CONTROLLED, 20, AT);
        assertRejected(() -> service.update(PRODUCT, new MallCatalogOpsService.ProductDraft("ROBOT", "编程机器人", null,
                "http://evil.example.com/a.jpg", null, null, List.of(), List.of(), List.of(), List.of(), List.of(), 3),
                OPERATOR), Error.MEDIA_URL_UNCONTROLLED);
        for (List<String> points : List.of(List.of("a", "a"), List.of("一二三四五六七八九十十一十二"),
                List.of("1", "2", "3", "4", "5", "6"))) {
            assertThatThrownBy(() -> MallCatalogOpsService.sellingPoints(points))
                    .isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    void imagesAreRecognisedByTheirBytes() {
        assertThat(MallCatalogOpsService.sniffImage(new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0})).isEqualTo(
                "image/jpeg");
        assertThat(MallCatalogOpsService.sniffImage("RIFF0000WEBPVP8 ".getBytes())).isEqualTo("image/webp");
        assertThatThrownBy(() -> MallCatalogOpsService.sniffImage("<svg></svg>".getBytes()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void creatingIsIdempotentPerKey() {
        UUID key = UUID.randomUUID();
        when(mapper.findProductByCreateKey(key)).thenReturn(null, PRODUCT, PRODUCT);
        when(mapper.insertProduct("ROBOT", "编程机器人", "BUY", key, null, AT)).thenReturn(PRODUCT);
        when(mapper.findProduct(PRODUCT)).thenReturn(new ProductRow(PRODUCT, "ROBOT", "编程机器人", null, null, "BUY",
                null, 0, "DRAFT", AT, AT, 0, key, null, null, true, null, null, "", null, null));

        assertThat(service.create(key, "ROBOT", "编程机器人", "BUY", OPERATOR).created()).isTrue();
        assertThat(service.create(key, "ROBOT", "编程机器人", "BUY", OPERATOR).created()).isFalse();
        assertRejected(() -> service.create(key, "ROBOT", "别的名字", "BUY", OPERATOR), Error.IDEMPOTENCY_CONFLICT);
        verify(mapper).insertOperation(eq(PRODUCT), eq("PRODUCT_CREATE"), anyString(), any(), any(), eq(AT));
    }

    @Test
    void importRejectsTombstonesBeforeWritingAnyProductChildren() {
        var product = new MallCatalogImport.Product(PRODUCT, "P1", "ROBOT", "机器人", null, null, "BUY",
                null, 0, "DRAFT", List.of(), List.of(), List.of(), List.of());
        when(mapper.productExists(PRODUCT)).thenReturn(true);
        when(mapper.upsertProduct(PRODUCT, "ROBOT", "机器人", null, null, "BUY", null, 0, "DRAFT", AT))
                .thenReturn(0);
        assertRejected(() -> service.importCatalog(List.of(product), "批次 abcd1234", OPERATOR), Error.VERSION_CONFLICT);
        verify(mapper, never()).disableSpecs(any(), any());
        verify(mapper, never()).disablePackItems(any(), any());
        verify(mapper, never()).insertOperation(eq(PRODUCT), eq("IMPORT"), anyString(), any(), any(), eq(AT));
    }

    @Test
    void importKeepsAnExistingOfferOfTheSameSpecMerchantAndCity() {
        UUID existing = UUID.randomUUID();
        UUID proposed = UUID.randomUUID();
        when(mapper.productExists(PRODUCT)).thenReturn(true);
        when(mapper.upsertProduct(PRODUCT, "ROBOT", "机器人", "一句话", null, "BUY", null, 0, "DRAFT", AT)).thenReturn(1);
        when(mapper.skuExists(SKU)).thenReturn(false);
        when(mapper.findSameOffer(SKU, MERCHANT, "370500")).thenReturn(existing);

        List<MallCatalogImport.Written> written = service.importCatalog(List.of(new MallCatalogImport.Product(PRODUCT,
                "P1", "ROBOT", "机器人", "一句话", null, "BUY", null, 0, "DRAFT", List.of("卖点"), null, null,
                List.of(new MallCatalogImport.Sku(SKU, "P1-A", "标准版", 10, List.of(new MallCatalogImport.Offer(
                        proposed, "P1-A|SHOP|370500", MERCHANT, "LOCAL_STORE", "370500", 100L, "ITEM", 3, true, 0, null,
                        null, null, null, "ACTIVE")))))), "批次 abcd1234", OPERATOR);

        assertThat(written).extracting(MallCatalogImport.Written::kind, MallCatalogImport.Written::created)
                .containsExactly(org.assertj.core.groups.Tuple.tuple(MallCatalogImport.Kind.PRODUCT, false),
                        org.assertj.core.groups.Tuple.tuple(MallCatalogImport.Kind.SKU, true),
                        org.assertj.core.groups.Tuple.tuple(MallCatalogImport.Kind.OFFER, false));
        assertThat(written.get(2).targetId()).isEqualTo(existing);
        verify(mapper).upsertOffer(eq(existing), eq(SKU), eq(MERCHANT), any(), eq("ACTIVE"), eq(AT));
        // 没带参数表、包装清单时原有的不动。
        verify(mapper, never()).disableSpecs(any(), any());
        verify(mapper, never()).disablePackItems(any(), any());
        verify(mapper).insertOperation(eq(PRODUCT), eq("IMPORT"), anyString(), any(), any(), eq(AT));
        verify(mapper, never()).insertOffer(any(), any(), any(), isNull(), any());
    }
}
