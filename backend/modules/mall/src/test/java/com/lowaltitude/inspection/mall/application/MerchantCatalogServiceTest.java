package com.lowaltitude.inspection.mall.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.mall.application.MallCatalogOpsService.OfferDraft;
import com.lowaltitude.inspection.mall.application.MallCatalogOpsService.Operator;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsOfferView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsProductDetailView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsProductView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsSkuView;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.OfferRow;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.ProductRow;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.SkuRow;
import org.junit.jupiter.api.Test;

/** 商家工作台“我的商品”在运营端商品服务外面加的规则：只碰自己的、供给只能是自己、上架看资质、只删自己的草稿。 */
class MerchantCatalogServiceTest {

    private static final UUID MERCHANT = UUID.fromString("c1000000-0000-4000-8000-000000000001");
    private static final UUID OTHER = UUID.fromString("c1000000-0000-4000-8000-000000000002");
    private static final UUID PRODUCT = UUID.fromString("c2000000-0000-4000-8000-000000000101");
    private static final UUID SKU = UUID.fromString("c3000000-0000-4000-8000-000000000101");
    private static final OffsetDateTime AT = OffsetDateTime.parse("2026-11-24T02:00:00Z");
    private static final Operator OPERATOR = new Operator(UUID.randomUUID(), "王芳");

    private final MallCatalogOpsService catalog = mock(MallCatalogOpsService.class);
    private final MallCatalogOpsMapper mapper = mock(MallCatalogOpsMapper.class);
    private boolean reviewed = true;
    private final MerchantCatalogService service = new MerchantCatalogService(catalog, mapper,
            ids -> reviewed ? Set.copyOf(ids) : Set.of());

    private static ProductRow owned(UUID owner) {
        return new ProductRow(PRODUCT, "ROBOT", "编程机器人", null, null, "BUY", null, 0, "DRAFT", AT, AT, 0, null,
                owner, owner == null ? null : "示例商家", true);
    }

    @Test
    void listsAndCreatesOnlyUnderTheMerchant() {
        UUID key = UUID.randomUUID();
        service.products(MERCHANT, null, null, null, null, 1, 20);
        verify(catalog).products(null, null, null, null, MERCHANT, 1, 20);
        service.create(MERCHANT, key, "ROBOT", "编程机器人", "BUY", OPERATOR);
        verify(catalog).create(key, "ROBOT", "编程机器人", "BUY", OPERATOR, MERCHANT);
    }

    @Test
    void otherMerchantsAndPlatformProductsLookMissing() {
        when(mapper.findProduct(PRODUCT)).thenReturn(owned(OTHER));
        assertThatThrownBy(() -> service.product(MERCHANT, PRODUCT))
                .isInstanceOf(MallOpsException.class)
                .extracting(e -> ((MallOpsException) e).error())
                .isEqualTo(MallOpsException.Error.NOT_FOUND);

        when(mapper.findProduct(PRODUCT)).thenReturn(owned(null));
        assertThatThrownBy(() -> service.changeStatus(MERCHANT, PRODUCT, "UNPUBLISH", 0, OPERATOR))
                .isInstanceOf(MallOpsException.class);
        verify(catalog, never()).changeStatus(eq(PRODUCT), eq("UNPUBLISH"), eq(0), eq(OPERATOR));
    }

    @Test
    void deletesOnlyOwnProducts() {
        when(mapper.findProduct(PRODUCT)).thenReturn(owned(OTHER));
        assertThatThrownBy(() -> service.delete(MERCHANT, PRODUCT, 0, OPERATOR))
                .isInstanceOf(MallOpsException.class)
                .extracting(e -> ((MallOpsException) e).error())
                .isEqualTo(MallOpsException.Error.NOT_FOUND);
        verify(catalog, never()).deleteDraft(PRODUCT, 0, OPERATOR, MERCHANT);

        when(mapper.findProduct(PRODUCT)).thenReturn(owned(MERCHANT));
        service.delete(MERCHANT, PRODUCT, 0, OPERATOR);
        verify(catalog).deleteDraft(PRODUCT, 0, OPERATOR, MERCHANT);

        when(mapper.findOffers(PRODUCT)).thenReturn(List.of(offerRow(UUID.randomUUID(), OTHER, "DISABLED")));
        assertThatThrownBy(() -> service.delete(MERCHANT, PRODUCT, 0, OPERATOR))
                .isInstanceOf(MallOpsException.class)
                .extracting(e -> ((MallOpsException) e).error())
                .isEqualTo(MallOpsException.Error.PRODUCT_NOT_DELETABLE);
    }

    @Test
    void offersAlwaysBelongToTheMerchant() {
        UUID key = UUID.randomUUID();
        when(mapper.findProduct(PRODUCT)).thenReturn(owned(MERCHANT));
        OfferDraft asked = new OfferDraft(SKU, OTHER, "LOCAL_STORE", "370500", 129900L, "ITEM", 3, true, 0L, null,
                null, null, null);
        service.createOffer(MERCHANT, PRODUCT, key, asked, OPERATOR);
        verify(catalog).createOffer(PRODUCT, key, new OfferDraft(SKU, MERCHANT, "LOCAL_STORE", "370500", 129900L,
                "ITEM", 3, true, 0L, null, null, null, null), OPERATOR);
    }

    @Test
    void publishingNeedsAReviewedQualificationButUnpublishingDoesNot() {
        when(mapper.findProduct(PRODUCT)).thenReturn(owned(MERCHANT));
        reviewed = false;
        assertThatThrownBy(() -> service.changeStatus(MERCHANT, PRODUCT, "PUBLISH", 0, OPERATOR))
                .isInstanceOf(MallOpsException.class)
                .extracting(e -> ((MallOpsException) e).error())
                .isEqualTo(MallOpsException.Error.MERCHANT_NOT_QUALIFIED);
        service.changeStatus(MERCHANT, PRODUCT, "UNPUBLISH", 0, OPERATOR);
        verify(catalog).changeStatus(PRODUCT, "UNPUBLISH", 0, OPERATOR);

        reviewed = true;
        service.changeStatus(MERCHANT, PRODUCT, "PUBLISH", 0, OPERATOR);
        verify(catalog).changeStatus(PRODUCT, "PUBLISH", 0, OPERATOR);
    }

    @Test
    void hidesCoSellerOffersAndRecomputesPublishBlockersForOwnOffers() {
        UUID ownOfferId = UUID.randomUUID();
        UUID otherOfferId = UUID.randomUUID();
        when(mapper.findProduct(PRODUCT)).thenReturn(owned(MERCHANT));
        OpsOfferView ownDisabled = new OpsOfferView(ownOfferId, SKU, "标准版", MERCHANT, "示例商家",
                MallMerchantKind.FACTORY_DIRECT, "370500", "东营市", 129900L, MallPriceUnit.ITEM, 10, true, 0L, null,
                null, null, null, OpsOfferStatus.DISABLED, true, AT, 0);
        OpsOfferView coSellerActive = new OpsOfferView(otherOfferId, SKU, "标准版", OTHER, "云翼科技",
                MallMerchantKind.AUTHORIZED_DEALER, null, null, 500000L, MallPriceUnit.ITEM, 20, true, 0L, null,
                null, null, null, OpsOfferStatus.ACTIVE, true, AT, 1);
        OpsProductDetailView raw = new OpsProductDetailView(
                new OpsProductView(PRODUCT, MallCategory.ROBOT, "编程机器人", "一句话简介", null, MallSaleMode.BUY, null, 0,
                        OpsProductStatus.DRAFT, AT, AT, 0, MERCHANT, "示例商家", true),
                List.of(), List.of(), List.of(), List.of(), List.of(),
                List.of(new OpsSkuView(SKU, "标准版", 10, OpsSkuStatus.ACTIVE, 0)),
                List.of(ownDisabled, coSellerActive),
                List.of());
        when(catalog.product(PRODUCT)).thenReturn(raw);

        OpsProductDetailView filtered = service.product(MERCHANT, PRODUCT);

        assertThat(filtered.offers()).containsExactly(ownDisabled);
        assertThat(filtered.publishBlockers()).containsExactly(OpsPublishBlocker.NO_ACTIVE_OFFER);
    }

    @Test
    void rejectsUpdatingOrTogglingAnotherMerchantsOfferAsNotFound() {
        UUID ownOfferId = UUID.randomUUID();
        UUID otherOfferId = UUID.randomUUID();
        OfferDraft draft = new OfferDraft(null, null, "LOCAL_STORE", "370500", 100L, "ITEM", 1, true, 0L, null,
                null, null, null);
        when(mapper.findProduct(PRODUCT)).thenReturn(owned(MERCHANT));
        when(mapper.findOffer(PRODUCT, otherOfferId)).thenReturn(offerRow(otherOfferId, OTHER, "ACTIVE"));
        when(mapper.findOffer(PRODUCT, ownOfferId)).thenReturn(offerRow(ownOfferId, MERCHANT, "ACTIVE"));

        assertThatThrownBy(() -> service.updateOffer(MERCHANT, PRODUCT, otherOfferId, draft, 1, OPERATOR))
                .isInstanceOf(MallOpsException.class)
                .extracting(e -> ((MallOpsException) e).error())
                .isEqualTo(MallOpsException.Error.NOT_FOUND);
        assertThatThrownBy(() -> service.changeOfferStatus(MERCHANT, PRODUCT, otherOfferId, "DEACTIVATE", 1, OPERATOR))
                .isInstanceOf(MallOpsException.class)
                .extracting(e -> ((MallOpsException) e).error())
                .isEqualTo(MallOpsException.Error.NOT_FOUND);
        verify(catalog, never()).updateOffer(any(), any(), any(), anyInt(), any());
        verify(catalog, never()).changeOfferStatus(any(), any(), any(), anyInt(), any());

        service.updateOffer(MERCHANT, PRODUCT, ownOfferId, draft, 1, OPERATOR);
        verify(catalog).updateOffer(PRODUCT, ownOfferId, draft, 1, OPERATOR);
        service.changeOfferStatus(MERCHANT, PRODUCT, ownOfferId, "DEACTIVATE", 1, OPERATOR);
        verify(catalog).changeOfferStatus(PRODUCT, ownOfferId, "DEACTIVATE", 1, OPERATOR);
    }

    @Test
    void publishingRequiresOwnActiveOfferEvenWhenCoSellerOfferIsActive() {
        UUID otherOfferId = UUID.randomUUID();
        ProductRow draftWithSummary = new ProductRow(PRODUCT, "ROBOT", "编程机器人", "有简介", null, "BUY", null, 0,
                "DRAFT", AT, AT, 0, null, MERCHANT, "示例商家", true);
        when(mapper.findProduct(PRODUCT)).thenReturn(draftWithSummary);
        when(mapper.findSkus(PRODUCT)).thenReturn(List.of(new SkuRow(SKU, PRODUCT, "标准版", 10, "ACTIVE", 0)));
        when(mapper.findOffers(PRODUCT)).thenReturn(List.of(offerRow(otherOfferId, OTHER, "ACTIVE")));

        assertThatThrownBy(() -> service.changeStatus(MERCHANT, PRODUCT, "PUBLISH", 0, OPERATOR))
                .isInstanceOfSatisfying(MallOpsException.class, e -> {
                    assertThat(e.error()).isEqualTo(MallOpsException.Error.PRODUCT_INCOMPLETE);
                    assertThat(e.blockers()).containsExactly("NO_ACTIVE_OFFER");
                });
        verify(catalog, never()).changeStatus(eq(PRODUCT), eq("PUBLISH"), eq(0), eq(OPERATOR));
    }

    private static OfferRow offerRow(UUID offerId, UUID merchantId, String status) {
        return new OfferRow(offerId, SKU, "标准版", merchantId, "商家", "FACTORY_DIRECT", "370500", 500000L, "ITEM",
                20, true, 0L, null, null, null, null, status, AT, 1, null);
    }
}
