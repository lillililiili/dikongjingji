package com.lowaltitude.inspection.mall.application;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.mall.application.MallRows.OfferRow;
import com.lowaltitude.inspection.mall.application.MallRows.PackItemRow;
import com.lowaltitude.inspection.mall.application.MallRows.ProductCardRow;
import com.lowaltitude.inspection.mall.application.MallRows.ProductRow;
import com.lowaltitude.inspection.mall.application.MallRows.SpecRow;

interface MallCatalogReadStore {

    long countProducts(MallProductCriteria criteria);

    List<ProductCardRow> findProducts(MallProductCriteria criteria, String sort, int limit, int offset);

    List<ProductCardRow> findRecommended(MallProductCriteria criteria, UUID accountId,
                                         List<UUID> viewed, List<UUID> searched,
                                         List<UUID> engaged, List<UUID> skipped, int limit, int offset);

    default List<MallSelection.CardRow> selectionCards(List<UUID> ids) {
        return List.of();
    }

    default List<MallSelection.FacetRow> facets(MallProductCriteria criteria) {
        return List.of();
    }

    Optional<ProductRow> findProduct(UUID productId);

    List<OfferRow> findOffers(UUID productId, String cityCode);

    List<SpecRow> findSpecs(UUID productId);

    List<PackItemRow> findPackItems(UUID productId);

    // 1.3.0：运营端录入的卖点、全部启用规格、图集和图文介绍（S3-1）。

    default List<String> findSellingPoints(UUID productId) {
        return List.of();
    }

    default List<MallRows.SkuRow> findSkus(UUID productId) {
        return List.of();
    }

    default List<String> findGallery(UUID productId) {
        return List.of();
    }

    default List<MallRows.IntroBlockRow> findIntroBlocks(UUID productId) {
        return List.of();
    }

    // 1.4.0（S4-4）：开票方、售后责任方，商品是否支持七天无理由。

    default List<MallRows.TradeTermsRow> findTradeTerms(List<UUID> offerIds) {
        return List.of();
    }

    default boolean findNoReasonReturn(UUID productId) {
        return true;
    }

    default List<MallGiftCourse.Row> findOfferGifts(List<UUID> offerIds) {
        return List.of();
    }
}
