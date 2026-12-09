package com.lowaltitude.inspection.mall.application;

import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.mall.application.MallCatalogOpsService.OfferDraft;
import com.lowaltitude.inspection.mall.application.MallCatalogOpsService.Operator;
import com.lowaltitude.inspection.mall.application.MallCatalogOpsService.ProductDraft;
import com.lowaltitude.inspection.mall.application.MallOpsException.Error;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsMediaView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsOfferView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsProductCreated;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsProductDetailView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsProductPageView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsProductView;
import com.lowaltitude.inspection.mall.application.MallOpsViews.OpsSkuView;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.OfferRow;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.ProductRow;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogOpsMapper.SkuRow;
import org.springframework.transaction.annotation.Transactional;

/**
 * 商家工作台“我的商品”（契约 contracts/openapi-merchant-catalog.yaml 1.1.0，迁移 V006、V007）：商家自己建商品、改资料、
 * 管规格和供给、上下架。规则和运营端的 {@link MallCatalogOpsService} 完全一样（这里只是套一层），另加四条：
 * <ul>
 *   <li>只能看、改自己建的商品（owner_organization_id 是本机构）；别家的和平台建的一律当作不存在。</li>
 *   <li>供给的商家只能是自己：建供给时不认请求里的 merchantId，一律记本机构。</li>
 *   <li>上架前机构的资质要审核通过（身份模块的 qualification_reviewed_at），否则 409 OPS_MERCHANT_NOT_QUALIFIED；
 *       下架、建草稿、改资料不受此限。</li>
 *   <li>只能删除自己创建、未使用的商品草稿。</li>
 * </ul>
 * 操作记录里的操作人是商家自己的账号；平台运营在“商品与供给”里能看到这些商品并下架。机构只从令牌里取，由控制器传入。
 */
public class MerchantCatalogService {

    private final MallCatalogOpsService catalog;
    private final MallCatalogOpsMapper mapper;
    private final MallInquiryPorts.MerchantQualifications qualifications;

    public MerchantCatalogService(MallCatalogOpsService catalog, MallCatalogOpsMapper mapper,
                                  MallInquiryPorts.MerchantQualifications qualifications) {
        this.catalog = catalog;
        this.mapper = mapper;
        this.qualifications = qualifications;
    }

    @Transactional(readOnly = true)
    public OpsProductPageView products(UUID merchantId, String keyword, String category, String saleMode,
                                       String status, int page, int size) {
        return catalog.products(keyword, category, saleMode, status, requireMerchant(merchantId), page, size);
    }

    @Transactional
    public OpsProductCreated create(UUID merchantId, UUID idempotencyKey, String category, String name,
                                    String saleMode, Operator operator) {
        UUID owner = requireMerchant(merchantId);
        return ownCreated(owner, catalog.create(idempotencyKey, category, name, saleMode, operator, owner));
    }

    @Transactional(readOnly = true)
    public OpsProductDetailView product(UUID merchantId, UUID productId) {
        return ownDetail(merchantId, catalog.product(requireOwned(merchantId, productId)));
    }

    @Transactional
    public OpsProductDetailView update(UUID merchantId, UUID productId, ProductDraft draft, Operator operator) {
        return ownDetail(merchantId, catalog.update(requireOwned(merchantId, productId), draft, operator));
    }

    /** 上架要资质审核通过且本机构有启用供给；下架随时可以。 */
    @Transactional
    public OpsProductDetailView changeStatus(UUID merchantId, UUID productId, String action, Integer version,
                                             Operator operator) {
        UUID id = requireOwned(merchantId, productId);
        if ("PUBLISH".equals(action)) {
            if (!qualifications.reviewed(Set.of(merchantId)).contains(merchantId)) {
                throw new MallOpsException(Error.MERCHANT_NOT_QUALIFIED);
            }
            requireOwnPublishableOffer(merchantId, id, version);
        }
        return ownDetail(merchantId, catalog.changeStatus(id, action, version, operator));
    }

    /** 删除自己的草稿；上架过的或已有其他共售商家供给的不能单方删除。 */
    @Transactional
    public void delete(UUID merchantId, UUID productId, Integer version, Operator operator) {
        ProductRow row = requireOwnedRow(merchantId, productId);
        if (version != null && version >= 0 && row.version() == version
                && (!row.deletable() || mapper.findOffers(row.productId()).stream()
                        .anyMatch(offer -> !merchantId.equals(offer.merchantId())))) {
            throw new MallOpsException(Error.PRODUCT_NOT_DELETABLE);
        }
        catalog.deleteDraft(row.productId(), version, operator, merchantId);
    }

    @Transactional
    public OpsProductDetailView createSku(UUID merchantId, UUID productId, String name, Integer sortOrder,
                                          Operator operator) {
        return ownDetail(merchantId, catalog.createSku(requireOwned(merchantId, productId), name, sortOrder, operator));
    }

    @Transactional
    public OpsProductDetailView updateSku(UUID merchantId, UUID productId, UUID skuId, String name,
                                          Integer sortOrder, String status, Integer version, Operator operator) {
        return ownDetail(merchantId, catalog.updateSku(requireOwned(merchantId, productId), skuId, name, sortOrder,
                status, version, operator));
    }

    /** 供给的商家一律是本机构，不认请求里填的。 */
    @Transactional
    public OpsProductCreated createOffer(UUID merchantId, UUID productId, UUID idempotencyKey, OfferDraft draft,
                                         Operator operator) {
        UUID id = requireOwned(merchantId, productId);
        if (draft == null) {
            throw new IllegalArgumentException("offer is required");
        }
        OfferDraft own = new OfferDraft(draft.skuId(), merchantId, draft.merchantKind(), draft.cityCode(),
                draft.priceAmountMinor(), draft.priceUnit(), draft.stockQuantity(), draft.expressAvailable(),
                draft.shippingFeeMinor(), draft.pickupPoint(), draft.deliveryNote(), draft.shippingNote(),
                draft.fulfilledFrom());
        return ownCreated(merchantId, catalog.createOffer(id, idempotencyKey, own, operator));
    }

    @Transactional
    public OpsProductDetailView updateOffer(UUID merchantId, UUID productId, UUID offerId, OfferDraft draft,
                                            Integer version, Operator operator) {
        UUID id = requireOwned(merchantId, productId);
        requireOwnOffer(merchantId, id, offerId);
        return ownDetail(merchantId, catalog.updateOffer(id, offerId, draft, version, operator));
    }

    @Transactional
    public OpsProductDetailView changeOfferStatus(UUID merchantId, UUID productId, UUID offerId, String action,
                                                  Integer version, Operator operator) {
        UUID id = requireOwned(merchantId, productId);
        requireOwnOffer(merchantId, id, offerId);
        return ownDetail(merchantId, catalog.changeOfferStatus(id, offerId, action, version, operator));
    }

    @Transactional
    public OpsMediaView uploadMedia(UUID merchantId, byte[] content, Operator operator) {
        requireMerchant(merchantId);
        return catalog.uploadMedia(content, operator);
    }

    private static UUID requireMerchant(UUID merchantId) {
        if (merchantId == null) {
            throw new IllegalArgumentException("merchant is required");
        }
        return merchantId;
    }

    /** 不是自己建的商品（含平台建的、别家的、已删除的）一律当作不存在。 */
    private UUID requireOwned(UUID merchantId, UUID productId) {
        return requireOwnedRow(merchantId, productId).productId();
    }

    private ProductRow requireOwnedRow(UUID merchantId, UUID productId) {
        requireMerchant(merchantId);
        ProductRow row = productId == null ? null : mapper.findProduct(productId);
        if (row == null || !merchantId.equals(row.ownerOrganizationId())) {
            throw new MallOpsException(Error.NOT_FOUND);
        }
        return row;
    }

    /** 不是本机构的供给（含运营挂载的共售商家供给）一律当作不存在。 */
    private void requireOwnOffer(UUID merchantId, UUID productId, UUID offerId) {
        if (offerId == null) {
            throw new IllegalArgumentException("offer is invalid");
        }
        OfferRow offer = mapper.findOffer(productId, offerId);
        if (offer == null || !merchantId.equals(offer.merchantId())) {
            throw new MallOpsException(Error.NOT_FOUND);
        }
    }

    private void requireOwnPublishableOffer(UUID merchantId, UUID productId, Integer version) {
        if (version == null) {
            return;
        }
        List<OfferRow> offers = mapper.findOffers(productId);
        if (offers.isEmpty()) {
            return;
        }
        ProductRow row = mapper.findProduct(productId);
        if (row == null || OpsProductStatus.PUBLISHED.name().equals(row.status()) || row.version() != version) {
            return;
        }
        List<SkuRow> skus = mapper.findSkus(productId);
        List<OfferRow> ownOffers = offers.stream().filter(offer -> merchantId.equals(offer.merchantId())).toList();
        List<OpsPublishBlocker> blockers = MallCatalogOpsService.publishBlockers(row, skus, ownOffers);
        if (!blockers.isEmpty()) {
            throw new MallOpsException(Error.PRODUCT_INCOMPLETE, blockers.stream().map(Enum::name).toList());
        }
    }

    private static OpsProductCreated ownCreated(UUID merchantId, OpsProductCreated created) {
        if (created == null) {
            return null;
        }
        return new OpsProductCreated(ownDetail(merchantId, created.detail()), created.created());
    }

    /** 商家工作台只返回本机构自己的供给，并按本机构供给重算上架缺项，不暴露他店库存与价格。 */
    private static OpsProductDetailView ownDetail(UUID merchantId, OpsProductDetailView detail) {
        if (detail == null) {
            return null;
        }
        List<OpsOfferView> ownOffers = detail.offers().stream()
                .filter(offer -> merchantId.equals(offer.merchantId()))
                .toList();
        if (ownOffers.size() == detail.offers().size()) {
            return detail;
        }
        return new OpsProductDetailView(detail.product(), detail.sellingPoints(), detail.specs(),
                detail.packItems(), detail.gallery(), detail.introBlocks(), detail.skus(), ownOffers,
                ownPublishBlockers(detail.product(), detail.skus(), ownOffers));
    }

    private static List<OpsPublishBlocker> ownPublishBlockers(OpsProductView product, List<OpsSkuView> skus,
                                                              List<OpsOfferView> ownOffers) {
        Set<OpsPublishBlocker> blockers = EnumSet.noneOf(OpsPublishBlocker.class);
        if (product.summary() == null || product.summary().isBlank()) {
            blockers.add(OpsPublishBlocker.SUMMARY_MISSING);
        }
        Set<UUID> activeSkus = new HashSet<>();
        for (OpsSkuView sku : skus) {
            if (sku.status() == OpsSkuStatus.ACTIVE) {
                activeSkus.add(sku.skuId());
            }
        }
        if (activeSkus.isEmpty()) {
            blockers.add(OpsPublishBlocker.NO_ACTIVE_SKU);
        }
        boolean activeOffer = ownOffers.stream()
                .anyMatch(offer -> offer.status() == OpsOfferStatus.ACTIVE && activeSkus.contains(offer.skuId()));
        if (!activeOffer) {
            blockers.add(OpsPublishBlocker.NO_ACTIVE_OFFER);
        }
        return List.copyOf(blockers);
    }
}
