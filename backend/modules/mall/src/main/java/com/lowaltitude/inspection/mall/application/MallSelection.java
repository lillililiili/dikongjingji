package com.lowaltitude.inspection.mall.application;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** 选购维度与运营维护共用的规则。场景只采用用户显式确认的标签。 */
public final class MallSelection {
    private MallSelection() { }

    public static final List<String> SCENES = List.of(
            "旅行航拍", "工业巡检", "教育实训", "地理测绘", "农业植保", "科研开发", "商业服务", "家庭陪伴");

    static List<String> sceneList(String text) {
        return text == null || text.isEmpty() ? List.of() : List.of(text.split(","));
    }

    public static Profile profile(String brand, String model, List<String> scenes) {
        return brand == null && model == null && scenes == null ? null : new Profile(brand, model, scenes);
    }

    static Profile forCategory(MallCategory category, Profile profile) {
        if (category != MallCategory.PARTS) return profile;
        if (profile != null && profile.scenes() != null && !profile.scenes().isEmpty()) {
            throw new IllegalArgumentException("accessories do not participate in equipment scenes");
        }
        return profile == null ? new Profile(null, null, List.of()) : new Profile(profile.brand(), profile.model(), List.of());
    }

    /** 编辑时 null 保留原字段，空字符串或空数组清空原值。 */
    public record Profile(String brand, String model, List<String> scenes) {
        public Profile {
            if (brand != null) brand = checked(brand, 80, "brand");
            if (model != null) model = checked(model, 100, "model");
            if (scenes != null) {
                if (scenes.size() > SCENES.size() || scenes.stream().anyMatch(s -> s == null || !SCENES.contains(s))
                        || Set.copyOf(scenes).size() != scenes.size()) {
                    throw new IllegalArgumentException("invalid or duplicate scene");
                }
                scenes = List.copyOf(scenes);
            }
        }

        public String encodedScenes() {
            return scenes == null ? null : String.join(",", scenes);
        }
    }

    public record Filter(String brand, String scene, String parameter, String value, String fulfilledFrom) {
        public Filter {
            brand = optional(brand, 80, "brand");
            scene = optional(scene, 16, "scene");
            parameter = optional(parameter, 40, "parameter");
            value = optional(value, 216, "value");
            fulfilledFrom = optional(fulfilledFrom, 120, "fulfilledFrom");
            if (scene != null && !SCENES.contains(scene)) {
                throw new IllegalArgumentException("invalid scene");
            }
            if ((parameter == null) != (value == null)) {
                throw new IllegalArgumentException("parameter and value must be specified together");
            }
        }

        public boolean empty() {
            return brand == null && scene == null && parameter == null && fulfilledFrom == null;
        }
    }

    private static String checked(String value, int max, String field) {
        String trimmed = value.strip();
        if (trimmed.codePointCount(0, trimmed.length()) > max || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("invalid " + field);
        }
        return trimmed;
    }

    private static String optional(String value, int max, String field) {
        return value == null || value.isBlank() ? null : checked(value, max, field);
    }

    public record FacetRow(String kind, String label, String value) { }
    public record Parameter(String label, List<String> values) { }
    public record Facets(List<String> brands, List<String> scenes, List<Parameter> parameters,
                         List<String> fulfilledFrom, Map<String, MallMediaView> sceneCovers) { }

    static Facets facets(List<FacetRow> rows) {
        List<String> brands = new ArrayList<>();
        List<String> scenes = new ArrayList<>();
        Map<String, MallMediaView> covers = new LinkedHashMap<>();
        Map<String, List<String>> parameters = new LinkedHashMap<>();
        List<String> origins = new ArrayList<>();
        for (FacetRow row : rows) {
            switch (row.kind()) {
                case "brand" -> brands.add(row.value());
                case "scene" -> {
                    scenes.add(row.value());
                    MallMediaView cover = MallCatalogReadService.secureMedia(row.label(), row.value());
                    if (cover != null) covers.put(row.value(), cover);
                }
                case "origin" -> origins.add(row.value());
                case "spec" -> parameters.computeIfAbsent(row.label(), key -> new ArrayList<>()).add(row.value());
                default -> throw new IllegalStateException("Unknown catalog facet");
            }
        }
        return new Facets(brands, SCENES.stream().filter(scenes::contains).toList(),
                parameters.entrySet().stream().map(e -> new Parameter(e.getKey(), e.getValue())).toList(), origins, covers);
    }

    public record CardRow(UUID productId, String brand, String model, String sceneNames,
                          String label, String value, String unit, Boolean comparable) { }

    record Card(String brand, String model, List<String> scenes, List<MallSpecView> specs) {
        static final Card EMPTY = new Card(null, null, List.of(), List.of());
    }

    static Map<UUID, Card> cards(List<CardRow> rows) {
        Map<UUID, Card> cards = new LinkedHashMap<>();
        for (CardRow row : rows) {
            Card card = cards.computeIfAbsent(row.productId(),
                    id -> new Card(row.brand(), row.model(), sceneList(row.sceneNames()), new ArrayList<>()));
            if (row.label() != null) {
                card.specs().add(new MallSpecView(row.label(), row.value(), row.unit(), row.comparable()));
            }
        }
        return cards;
    }
}
