package com.lowaltitude.inspection.mall.application;

import java.io.IOException;
import java.util.concurrent.Semaphore;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;

/** 公开只读。照片仅交给本次检索，不写入商城素材库或用户资料。 */
@RestController
public final class MallImageSearchController {
    public static final String PATH = "/api/v1/mall/image-search";
    private static final int MAX_BYTES = 8 * 1024 * 1024;

    private final MallImageSearchService service;
    // 每个实例最多同时读取和解码两张查询图，避免匿名请求排队占满内存。
    private final Semaphore searches = new Semaphore(2);

    public MallImageSearchController(MallImageSearchService service) {
        this.service = service;
    }

    @PostMapping(PATH)
    public ResponseEntity<MallImageSearchService.Result> search(
            @RequestParam String cityCode,
            @RequestParam MultiValueMap<String, MultipartFile> files) {
        var photos = files.get("file");
        if (files.size() != 1 || photos == null || photos.size() != 1 || photos.get(0).isEmpty()) {
            throw new IllegalArgumentException("one image required");
        }
        var photo = photos.get(0);
        if (photo.getSize() > MAX_BYTES) throw new MaxUploadSizeExceededException(MAX_BYTES);
        if (!searches.tryAcquire()) throw new MallImageSearchService.Unavailable();
        try {
            // 手机可能上传通用 MIME。由检索服务按实际图像内容检查格式和像素尺寸。
            var result = service.search(cityCode.trim(), photo.getBytes());
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
        } catch (IOException unavailable) {
            throw new MallImageSearchService.Unavailable();
        } finally {
            searches.release();
        }
    }
}
