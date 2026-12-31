package com.lowaltitude.inspection.mall.application;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.account.application.CustomerAccount;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商品列表和详情公开，个性化推荐只读取当前客户的信号（契约 contracts/openapi-mall-catalog.yaml）。
 * cityCode 声明为 required = false，缺失时由读服务按参数无效处理并返回 400，而不是落到通用的 500。
 */
@RestController
public final class MallCatalogController {

    private final MallCatalogReadService service;

    public MallCatalogController(MallCatalogReadService service) {
        this.service = service;
    }

    @GetMapping("/api/v1/mall/products")
    public MallProductPageView products(
            @RequestParam(required = false) String cityCode,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) List<String> saleModes,
            @RequestParam(required = false) List<String> experienceBadges,
            @RequestParam(required = false) List<String> merchantKinds,
            @RequestParam(required = false) Long minPriceMinor,
            @RequestParam(required = false) Long maxPriceMinor,
            // 1.4.0：商家主页的“在售”，只看这家商家的供给。
            @RequestParam(required = false) UUID merchantId,
            @RequestParam(required = false) String shelf,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) String scene,
            @RequestParam(required = false) String parameter,
            @RequestParam(required = false) String value,
            @RequestParam(required = false) String fulfilledFrom,
            @RequestParam(defaultValue = "false") boolean includeFacets,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        var filter = new MallSelection.Filter(brand, scene, parameter, value, fulfilledFrom);
        return service.listProducts(new MallProductSearch(
                trim(cityCode),
                category,
                keyword,
                saleModes,
                experienceBadges,
                merchantKinds,
                minPriceMinor,
                maxPriceMinor,
                sort,
                page,
                size,
                merchantId,
                shelf,
                filter.empty() ? null : filter,
                includeFacets));
    }

    @PostMapping("/api/v1/mall/recommendations")
    public ResponseEntity<MallProductPageView> recommendations(Authentication authentication,
                                                              @RequestBody RecommendationRequest request) {
        var page = service.recommend(CustomerAccount.of(authentication), trim(request.cityCode()), request.shelf(),
                request.page(), request.size(), request.viewed(), request.searched(),
                request.engaged(), request.skipped());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(page);
    }

    public record RecommendationRequest(String cityCode, String shelf, int page, int size,
                                        List<UUID> viewed, List<UUID> searched,
                                        List<UUID> engaged, List<UUID> skipped) {}

    @GetMapping("/api/v1/mall/products/{productId}")
    public MallProductDetailView product(
            @PathVariable UUID productId,
            @RequestParam(required = false) String cityCode
    ) {
        return service.findProduct(productId, trim(cityCode));
    }

    private static String trim(String value) {
        return value == null ? null : value.trim();
    }
}
