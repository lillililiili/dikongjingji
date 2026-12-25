package com.lowaltitude.inspection.mall.application;

import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class MallImageSearchServiceTest {
    private final MallCatalogReadService catalog = mock(MallCatalogReadService.class);
    private final MallCatalogMapper mapper = mock(MallCatalogMapper.class);
    private final DinoImageEncoder encoder = mock(DinoImageEncoder.class);

    private static byte[] photo(int shade) throws IOException {
        var image = new BufferedImage(96, 96, BufferedImage.TYPE_INT_RGB);
        for (int i = 0; i < 96; i++) {
            for (int j = 0; j < 48; j++) image.setRGB(i, j, shade * 0x010101);
        }
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(image, "png", bytes);
        return bytes.toByteArray();
    }

    @Test
    void rejectsInvalidImagesAndCitiesBeforeLookingAtCatalog() throws Exception {
        var search = new MallImageSearchService(catalog, mapper, url -> Optional.empty(), encoder);
        assertThatThrownBy(() -> search.search("wrong city", photo(180))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> search.search("370500", new byte[]{1,2})).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> search.search("370500", new byte[8 * 1024 * 1024 + 1]))
                .isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(catalog, mapper, encoder);
    }

    @Test
    void ranksBestOfGalleryAcrossPagesWithoutLeakingCachedStockAcrossCities() throws Exception {
        var reads = new AtomicInteger();
        byte[] query = photo(210);
        var service = new MallImageSearchService(catalog, mapper, url -> {
            reads.incrementAndGet();
            try { return Optional.of(photo(Integer.parseInt(url))); }
            catch (IOException failure) { throw new AssertionError(failure); }
        }, encoder);
        when(encoder.encode(any())).thenAnswer(invocation -> {
            BufferedImage image = invocation.getArgument(0);
            float projection = (image.getRGB(0, 0) & 255) / 210f;
            return new float[]{projection, (float)Math.sqrt(1 - projection * projection)};
        });
        var a = card("100");
        var b = card("130");
        var c = card("150");
        var d = card("70");
        when(catalog.listProducts(any())).thenAnswer(invocation -> {
            MallProductSearch search = invocation.getArgument(0);
            assertThat(search.shelf()).isEqualTo("CITY");
            if ("370100".equals(search.cityCode())) return new MallProductPageView(1, 50, 1, false, List.of(b));
            return search.page() == 1 ? new MallProductPageView(1, 50, 51, true, List.of(a,b))
                    : new MallProductPageView(2, 50, 51, false, List.of(c,d));
        });
        when(mapper.findGalleryImages(any())).thenAnswer(invocation ->
                invocation.<List<UUID>>getArgument(0).contains(a.productId())
                        ? List.of(new MallRows.GalleryImage(a.productId(), "210"),
                                  new MallRows.GalleryImage(a.productId(), "100")) : List.of());
        var results = service.search("370500", query);
        assertThat(results.same()).containsExactly(a);
        assertThat(results.similar()).containsExactly(c, b);
        assertThat(service.search("370100", query)).isEqualTo(new MallImageSearchService.Result(List.of(), List.of(b)));
        assertThat(reads.get()).isEqualTo(5);
    }

    @Test
    void unreadableCatalogAndBlankPhotoHaveDifferentOutcomes() throws IOException {
        var search = new MallImageSearchService(catalog, mapper, url -> Optional.empty(), encoder);
        when(catalog.listProducts(any())).thenReturn(new MallProductPageView(1, 50, 1, false, List.of(card("missing"))));
        when(encoder.encode(any())).thenReturn(null, new float[]{1f});
        assertThat(search.search("370500", photo(0))).isEqualTo(new MallImageSearchService.Result(List.of(), List.of()));
        assertThatThrownBy(() -> search.search("370500", photo(210))).isInstanceOf(MallImageSearchService.Unavailable.class);
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "MALL_IMAGE_SEARCH_MODEL", matches = ".+")
    void realEncoderExtractsNormalizedFeaturesAndSkipsBlankPhotos() throws Exception {
        try (var real = new DinoImageEncoder(Path.of(System.getenv("MALL_IMAGE_SEARCH_MODEL")))) {
            var image = DinoImageEncoder.decode(photo(210), false);
            float[] features = real.encode(image);
            assertThat(features).hasSize(384);
            assertThat(MallImageSearchService.similarity(features, real.encode(image))).isGreaterThan(0.999);
            assertThat(real.encode(DinoImageEncoder.decode(photo(0), false))).isNull();
        }
    }

    private MallProductCardView card(String image) {
        return new MallProductCardView(UUID.randomUUID(), MallCategory.ROBOT, "机器人", new MallMediaView(image, ""),
                MallSaleMode.BUY, null, new MallListPriceView(123L, MallPriceUnit.ITEM, false), 1);
    }
}
