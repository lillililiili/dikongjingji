package com.lowaltitude.inspection.mall.application;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.mall.application.MallRows.OfferRow;
import com.lowaltitude.inspection.mall.application.MallRows.PackItemRow;
import com.lowaltitude.inspection.mall.application.MallRows.ProductCardRow;
import com.lowaltitude.inspection.mall.application.MallRows.ProductRow;
import com.lowaltitude.inspection.mall.application.MallRows.SpecRow;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogMapper;

final class PostgresMallCatalogReadStore implements MallCatalogReadStore {

    private final MallCatalogMapper mapper;

    PostgresMallCatalogReadStore(MallCatalogMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public long countProducts(MallProductCriteria criteria) {
        return mapper.countProducts(
                criteria.cityCode(),
                criteria.category(),
                criteria.keyword(),
                criteria.saleModes(),
                criteria.experienceBadges(),
                criteria.merchantKinds(),
                criteria.minPriceMinor(),
                criteria.maxPriceMinor(),
                criteria.merchantId(),
                criteria.shelf(),
                criteria.selection());
    }

    @Override
    public List<ProductCardRow> findProducts(
            MallProductCriteria criteria, String sort, int limit, int offset
    ) {
        return mapper.findProducts(
                criteria.cityCode(),
                criteria.category(),
                criteria.keyword(),
                criteria.saleModes(),
                criteria.experienceBadges(),
                criteria.merchantKinds(),
                criteria.minPriceMinor(),
                criteria.maxPriceMinor(),
                criteria.merchantId(),
                criteria.shelf(),
                criteria.selection(),
                sort,
                limit,
                offset);
    }

    @Override
    public List<ProductCardRow> findRecommended(MallProductCriteria criteria, UUID accountId,
                                                 List<UUID> viewed, List<UUID> searched,
                                                 List<UUID> engaged, List<UUID> skipped, int limit, int offset) {
        // 和首页本地好物共用同一套取前四件的规则，推荐流翻页时也保持这一范围。
        List<UUID> local = List.of();
        if ("CITY".equals(criteria.shelf())) {
            var nearby = new MallProductCriteria(criteria.cityCode(), criteria.category(), null, List.of(),
                    List.of(), List.of(), null, null, null, "LOCAL");
            local = findProducts(nearby, MallProductSort.DEFAULT.name(), 4, 0).stream()
                    .map(ProductCardRow::productId).toList();
        }
        return mapper.findRecommended(criteria.cityCode(), criteria.shelf(), accountId, viewed, searched,
                engaged, skipped, local, limit, offset);
    }

    @Override
    public List<MallSelection.CardRow> selectionCards(List<UUID> ids) {
        return ids.isEmpty() ? List.of() : mapper.selectionCards(ids);
    }

    @Override
    public List<MallSelection.FacetRow> facets(MallProductCriteria criteria) {
        return mapper.facets(criteria.cityCode(), criteria.category(), criteria.shelf(), criteria.merchantId());
    }

    @Override
    public Optional<ProductRow> findProduct(UUID productId) {
        return mapper.findProduct(productId);
    }

    @Override
    public List<OfferRow> findOffers(UUID productId, String cityCode) {
        return mapper.findOffers(productId, cityCode);
    }

    @Override
    public List<SpecRow> findSpecs(UUID productId) {
        return mapper.findSpecs(productId);
    }

    @Override
    public List<PackItemRow> findPackItems(UUID productId) {
        return mapper.findPackItems(productId);
    }

    @Override
    public List<String> findSellingPoints(UUID productId) {
        return mapper.findSellingPoints(productId);
    }

    @Override
    public List<MallRows.SkuRow> findSkus(UUID productId) {
        return mapper.findSkus(productId);
    }

    @Override
    public List<String> findGallery(UUID productId) {
        return mapper.findGallery(productId);
    }

    @Override
    public List<MallRows.IntroBlockRow> findIntroBlocks(UUID productId) {
        return mapper.findIntroBlocks(productId);
    }

    @Override
    public List<MallRows.TradeTermsRow> findTradeTerms(List<UUID> offerIds) {
        return offerIds.isEmpty() ? List.of() : mapper.findTradeTerms(offerIds);
    }

    @Override
    public boolean findNoReasonReturn(UUID productId) {
        Boolean value = mapper.findNoReasonReturn(productId);
        return value == null || value;
    }

    @Override
    public List<MallGiftCourse.Row> findOfferGifts(List<UUID> offerIds) {
        return offerIds.isEmpty() ? List.of() : mapper.findOfferGifts(offerIds);
    }
}
