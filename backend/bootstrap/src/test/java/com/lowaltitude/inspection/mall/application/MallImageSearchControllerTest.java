package com.lowaltitude.inspection.mall.application;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.bootstrap.api.GlobalExceptionHandler;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class MallImageSearchControllerTest {
    private static final String PATH = "/api/v1/mall/image-search";
    private static final int LIMIT = 8 * 1024 * 1024;
    private final MallImageSearchService service = mock(MallImageSearchService.class);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new MallImageSearchController(service))
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();

    @Test
    void passesTheSelectedCityAndPhotoToSearchAndReturnsUncachedCatalogCards() throws Exception {
        var product = new MallProductCardView(UUID.randomUUID(), MallCategory.ROBOT, "编程机器人", null,
                MallSaleMode.BUY, null, new MallListPriceView(129900L, MallPriceUnit.ITEM, false), 2);
        byte[] image = {1, 2, 3};
        when(service.search("370500", image))
                .thenReturn(new MallImageSearchService.Result(List.of(product), List.of()));

        mvc.perform(multipart(PATH).file("file", image).param("cityCode", " 370500 "))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.same[0].productId").value(product.productId().toString()))
                .andExpect(jsonPath("$.same[0].price.fromAmountMinor").value(129900))
                .andExpect(jsonPath("$.similar").isEmpty());
    }

    @Test
    void requiresOneNonemptyFileAndACity() throws Exception {
        var file = new MockMultipartFile("file", new byte[]{1});
        for (var request : List.of(
                multipart(PATH).file(file),
                multipart(PATH).param("cityCode", "370500"),
                multipart(PATH).file("file", new byte[0]).param("cityCode", "370500"),
                multipart(PATH).file("other", new byte[]{1}).param("cityCode", "370500"),
                multipart(PATH).file(file).file(file).param("cityCode", "370500"),
                multipart(PATH).file(file).file("other", new byte[]{1}).param("cityCode", "370500"),
                post(PATH).param("cityCode", "370500"))) {
            mvc.perform(request).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
        }
        verifyNoInteractions(service);
    }

    @Test
    void limitsBytesBeforeCallingSearchButAllowsTheBoundary() throws Exception {
        mvc.perform(multipart(PATH).file("file", new byte[LIMIT + 1]).param("cityCode", "370500"))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.code").value("MALL_IMAGE_TOO_LARGE"));
        verifyNoInteractions(service);
        when(service.search(eq("370500"), any(byte[].class)))
                .thenReturn(new MallImageSearchService.Result(List.of(), List.of()));
        mvc.perform(multipart(PATH).file("file", new byte[LIMIT]).param("cityCode", "370500"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.same").isEmpty())
                .andExpect(jsonPath("$.similar").isEmpty());
    }

    @Test
    void invalidImagesAndUnavailableSearchNeverLookLikeEmptyResults() throws Exception {
        when(service.search(eq("370500"), any(byte[].class)))
                .thenThrow(new IllegalArgumentException("invalid image"))
                .thenThrow(new MallImageSearchService.Unavailable())
                .thenReturn(new MallImageSearchService.Result(List.of(), List.of()));
        var upload = multipart(PATH).file("file", new byte[]{1}).param("cityCode", "370500");
        mvc.perform(upload).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMON_INVALID_ARGUMENT"));
        mvc.perform(upload).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("MALL_IMAGE_SEARCH_UNAVAILABLE"));
        mvc.perform(upload).andExpect(status().isOk());
    }
}
