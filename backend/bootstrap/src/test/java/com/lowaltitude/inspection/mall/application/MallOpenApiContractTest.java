package com.lowaltitude.inspection.mall.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.yaml.snakeyaml.Yaml;

/** 契约和实现逐项对照：路由、每个返回对象的字段、每个枚举的取值。 */
class MallOpenApiContractTest {

    private static final Path CONTRACT = Path.of("..", "..", "contracts", "openapi-mall-catalog.yaml");

    private static final Map<String, Class<? extends Record>> SCHEMA_RECORDS = Map.ofEntries(
            Map.entry("MediaAsset", MallMediaView.class),
            Map.entry("MallListPrice", MallListPriceView.class),
            Map.entry("MallProductCard", MallProductCardView.class),
            Map.entry("MallImageSearchResult", MallImageSearchService.Result.class),
            Map.entry("MallProductPage", MallProductPageView.class),
            Map.entry("MallMerchant", MallMerchantView.class),
            Map.entry("MallOffer", MallOfferView.class),
            Map.entry("GiftCourse", MallGiftCourse.class),
            Map.entry("MallSpec", MallSpecView.class),
            Map.entry("MallPackItem", MallPackItemView.class),
            Map.entry("MallSku", MallSkuView.class),
            Map.entry("MallIntroBlock", MallIntroBlockView.class),
            Map.entry("MallFacets", MallSelection.Facets.class),
            Map.entry("MallParameter", MallSelection.Parameter.class),
            Map.entry("MallProductDetail", MallProductDetailView.class));

    private static final Map<String, Class<? extends Enum<?>>> SCHEMA_ENUMS = Map.of(
            "MallCategory", MallCategory.class,
            "MallProductSort", MallProductSort.class,
            "MallSaleMode", MallSaleMode.class,
            "MallExperienceBadge", MallExperienceBadge.class,
            "MallPriceUnit", MallPriceUnit.class,
            "MallMerchantKind", MallMerchantKind.class);

    @Test
    void catalogReadsAndImageSearchArePublicButPersonalizationRequiresLogin() throws Exception {
        List<String> routes = new ArrayList<>();
        for (Method method : MallCatalogController.class.getDeclaredMethods()) {
            GetMapping get = method.getAnnotation(GetMapping.class);
            if (get != null) {
                routes.add(get.value()[0]);
            }
        }
        Map<String, Object> paths = map(root().get("paths"));

        assertThat(routes).hasSize(2);
        for (String path : routes) {
            assertThat(map(map(paths.get(path)).get("get")).get("security")).isEqualTo(List.of());
        }
        Method personal = Arrays.stream(MallCatalogController.class.getDeclaredMethods())
                .filter(m -> m.isAnnotationPresent(PostMapping.class)).findFirst().orElseThrow();
        String post = personal.getAnnotation(PostMapping.class).value()[0];
        Map<String, Object> operation = map(map(paths.get(post)).get("post"));
        assertThat(operation.get("security")).isEqualTo(List.of(Map.of("bearerAuth", List.of())));
        Map<String, Object> body = map(map(map(operation.get("requestBody")).get("content")).get("application/json"));
        assertThat(map(map(body.get("schema")).get("properties")).keySet())
                .containsExactlyInAnyOrder("cityCode", "shelf", "page", "size", "viewed", "searched",
                        "engaged", "skipped");
        routes.add(post);
        Method imageSearch = Arrays.stream(MallImageSearchController.class.getDeclaredMethods())
                .filter(m -> m.isAnnotationPresent(PostMapping.class)).findFirst().orElseThrow();
        String searchPath = imageSearch.getAnnotation(PostMapping.class).value()[0];
        Map<String, Object> search = map(map(paths.get(searchPath)).get("post"));
        assertThat(search.get("security")).isEqualTo(List.of());
        assertThat(search.get("parameters")).isEqualTo(List.of(Map.of("$ref", "#/components/parameters/CityCode")));
        Map<String, Object> form = map(map(map(search.get("requestBody")).get("content")).get("multipart/form-data"));
        assertThat(map(form.get("schema")).get("required")).isEqualTo(List.of("file"));
        assertThat(map(search.get("responses")).keySet()).contains("200", "400", "413", "429", "503");
        routes.add(searchPath);
        assertThat(paths.keySet()).containsExactlyInAnyOrderElementsOf(routes);
    }

    @Test
    void everyResponseObjectHasExactlyTheFieldsTheContractRequires() {
        Map<String, Object> schemas = schemas();

        assertThat(SCHEMA_RECORDS).allSatisfy((schemaName, recordType) -> {
            Map<String, Object> schema = map(schemas.get(schemaName));
            List<String> fields = Arrays.stream(recordType.getRecordComponents())
                    .map(RecordComponent::getName)
                    .toList();

            assertThat(schema).as(schemaName).isNotNull();
            assertThat(schema.get("additionalProperties")).as(schemaName).isEqualTo(false);
            assertThat(map(schema.get("properties")).keySet())
                    .as(schemaName + " properties")
                    .containsExactlyInAnyOrderElementsOf(fields);
            assertThat(strings(schema.get("required")))
                    .as(schemaName + " required")
                    .containsExactlyInAnyOrderElementsOf(fields);
        });
    }

    @Test
    void enumValuesMatchTheContract() {
        Map<String, Object> schemas = schemas();

        assertThat(SCHEMA_ENUMS).allSatisfy((schemaName, enumType) ->
                assertThat(strings(map(schemas.get(schemaName)).get("enum")))
                        .as(schemaName)
                        .containsExactlyElementsOf(Arrays.stream(enumType.getEnumConstants())
                                .map(Enum::name)
                                .toList()));
    }

    // 1.2.0：商品详情的每个供给说明这家商家能不能在线收款，总是给出（不会是 null）。
    @Test
    void eachOfferAlwaysSaysWhetherItsMerchantTakesPaymentOnline() {
        Map<String, Object> offer = map(schemas().get("MallOffer"));

        assertThat(map(map(offer.get("properties")).get("onlinePayment")).get("type")).isEqualTo("boolean");
        assertThat(strings(offer.get("required"))).contains("onlinePayment");
        assertThat(Arrays.stream(MallOfferView.class.getRecordComponents())
                .filter(component -> component.getName().equals("onlinePayment"))
                .map(RecordComponent::getType)).containsExactly(boolean.class);
    }

    @Test
    void productListDeclaresTheOptionalRecommendationShelf() {
        Map<String, Object> contract = root();
        assertThat(map(contract.get("info")).get("version")).isEqualTo("1.13.0");
        Map<String, Object> path = map(map(contract.get("paths")).get("/api/v1/mall/products"));
        List<?> parameters = (List<?>) map(path.get("get")).get("parameters");
        assertThat(parameters.stream().map(MallOpenApiContractTest::map)
                .filter(parameter -> "shelf".equals(parameter.get("name"))).toList())
                .singleElement().satisfies(shelf -> {
                    assertThat(shelf.get("in")).isEqualTo("query");
                    assertThat(shelf.get("required")).isEqualTo(false);
                    assertThat(strings(map(shelf.get("schema")).get("enum")))
                            .containsExactly("CITY", "LOCAL", "NATIONWIDE");
                });
    }

    // 1.3.0（S3-1 / S4-4）：库存可空（不跟踪），卖点、规格、图集、图文总是给出（可以是空数组）。
    @Test
    void detailCarriesStockSellingPointsSkusGalleryAndIntroduction() {
        Map<String, Object> offer = map(schemas().get("MallOffer"));
        Map<String, Object> stock = map(map(offer.get("properties")).get("stockQuantity"));
        assertThat(stock.get("type")).isEqualTo(List.of("integer", "null"));
        assertThat(Arrays.stream(MallOfferView.class.getRecordComponents())
                .filter(component -> component.getName().equals("stockQuantity"))
                .map(RecordComponent::getType)).containsExactly(Integer.class);
        Map<String, Object> detail = map(map(schemas().get("MallProductDetail")).get("properties"));
        for (String field : List.of("sellingPoints", "skus", "gallery", "introBlocks")) {
            assertThat(map(detail.get(field)).get("type")).as(field).isEqualTo("array");
        }
        assertThat(map(detail.get("sellingPoints")).get("maxItems"))
                .isEqualTo(MallCatalogOpsService.MAX_SELLING_POINTS);
        assertThat(strings(map(map(map(schemas().get("MallIntroBlock")).get("properties")).get("type")).get("enum")))
                .containsExactly("TEXT", "IMAGE");
    }

    @Test
    void everySchemaInTheContractIsCoveredByThisTest() {
        List<String> covered = new ArrayList<>(SCHEMA_RECORDS.keySet());
        covered.addAll(SCHEMA_ENUMS.keySet());
        covered.add("ApiError");

        assertThat(schemas().keySet()).containsExactlyInAnyOrderElementsOf(covered);
    }

    private static Map<String, Object> root() {
        try {
            return new Yaml().load(Files.readString(CONTRACT));
        } catch (java.io.IOException exception) {
            throw new java.io.UncheckedIOException(exception);
        }
    }

    private static Map<String, Object> schemas() {
        return map(map(root().get("components")).get("schemas"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }

    @SuppressWarnings("unchecked")
    private static List<String> strings(Object value) {
        return (List<String>) value;
    }
}
