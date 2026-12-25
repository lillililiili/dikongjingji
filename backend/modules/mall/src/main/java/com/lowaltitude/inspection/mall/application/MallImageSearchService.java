package com.lowaltitude.inspection.mall.application;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;

import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogMapper;

/** 查询图不缓存。只复用已上架商品的不可变素材特征，价格和可见范围每次从商城读。 */
public final class MallImageSearchService {
    private static final double LIKELY_SAME = 0.84;
    private static final double SIMILAR = 0.55;
    private static final int GROUP_LIMIT = 20;
    private static final int PAGE_SIZE = 50;
    private final MallCatalogReadService catalog;
    private final MallCatalogMapper mapper;
    private final Function<String, Optional<byte[]>> images;
    private final DinoImageEncoder encoder;
    private final Map<String, float[]> cache = new LinkedHashMap<>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, float[]> eldest) {
            return size() > 16000;
        }
    };

    MallImageSearchService(MallCatalogReadService catalog, MallCatalogMapper mapper,
                           Function<String, Optional<byte[]>> images, DinoImageEncoder encoder) {
        this.catalog = catalog;
        this.mapper = mapper;
        this.images = images;
        this.encoder = encoder;
    }

    public record Result(List<MallProductCardView> same, List<MallProductCardView> similar) {}
    private record Match(MallProductCardView card, double score) {}
    public static final class Unavailable extends RuntimeException {
        public Unavailable() {}
        Unavailable(Throwable cause) { super(cause); }
    }

    public Result search(String cityCode, byte[] photo) {
        MallCatalogReadService.requireCityCode(cityCode);
        var query = encoder.encode(DinoImageEncoder.decode(photo, false));
        if (query == null) return new Result(List.of(), List.of());
        long started = System.nanoTime();
        var matches = new HashMap<UUID, Match>();
        boolean hasImages = false;
        boolean compared = false;
        for (int page = 1; ; page++) {
            var products = catalog.listProducts(new MallProductSearch(cityCode, null, null, null, null, null,
                    null, null, null, page, PAGE_SIZE, null, "CITY"));
            if (products.items().isEmpty()) break;
            var photos = productPhotos(products.items());
            for (var product : products.items()) {
                double best = -1;
                for (String url : photos.get(product.productId())) {
                    // 冷缓存分次填充，超时不返回只查过部分商品的排名。
                    if (System.nanoTime() - started > TimeUnit.SECONDS.toNanos(10)) throw new Unavailable();
                    hasImages = true;
                    float[] vector = catalogVector(url);
                    if (vector == null) continue;
                    compared = true;
                    best = Math.max(best, similarity(query, vector));
                }
                if (best >= SIMILAR) matches.put(product.productId(), new Match(product, best));
            }
            if (!products.hasMore()) break;
        }
        if (hasImages && !compared) throw new Unavailable();
        var ranked = new ArrayList<>(matches.values());
        ranked.sort(Comparator.comparingDouble(Match::score).reversed().thenComparing(m -> m.card().productId()));
        var same = new ArrayList<MallProductCardView>();
        var similar = new ArrayList<MallProductCardView>();
        for (var match : ranked) {
            var group = match.score() >= LIKELY_SAME ? same : similar;
            if (group.size() < GROUP_LIMIT) group.add(match.card());
        }
        return new Result(List.copyOf(same), List.copyOf(similar));
    }

    private Map<UUID, Set<String>> productPhotos(List<MallProductCardView> products) {
        Map<UUID, Set<String>> urls = new HashMap<>();
        for (var product : products) {
            var images = new LinkedHashSet<String>();
            if (product.coverImage() != null) images.add(product.coverImage().url());
            urls.put(product.productId(), images);
        }
        for (var image : mapper.findGalleryImages(List.copyOf(urls.keySet()))) {
            urls.get(image.productId()).add(image.url());
        }
        return urls;
    }

    private float[] catalogVector(String url) {
        synchronized (cache) {
            var hit = cache.get(url);
            if (hit != null) return hit;
        }
        try {
            var bytes = images.apply(url);
            if (bytes.isEmpty()) return null;
            var vector = encoder.encode(DinoImageEncoder.decode(bytes.get(), true));
            if (vector != null) {
                synchronized (cache) {
                    cache.put(url, vector);
                }
            }
            return vector;
        } catch (IllegalArgumentException invalidCatalogImage) {
            return null;
        } catch (MallOpsPorts.MediaStoreUnavailableException failure) {
            throw new Unavailable(failure);
        }
    }

    static double similarity(float[] a, float[] b) {
        double dot = 0;
        for (int i = 0; i < a.length; i++) dot += a[i] * b[i];
        return dot;
    }
}
