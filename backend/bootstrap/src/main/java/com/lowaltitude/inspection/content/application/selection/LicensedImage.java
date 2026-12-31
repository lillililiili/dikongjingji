package com.lowaltitude.inspection.content.application.selection;

import com.fasterxml.jackson.databind.JsonNode;
import com.lowaltitude.inspection.content.application.NewsSelectionPolicy;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.UUID;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** 只复用平台既有图片或处理签约供稿内联像素，永远不据图片地址发起网络请求。 */
final class LicensedImage {
    private static final Logger LOG = LoggerFactory.getLogger(LicensedImage.class);
    private final OpsMediaService media;

    LicensedImage(OpsMediaService media) {
        this.media = media;
    }

    boolean platform(String url) {
        return url != null && url.length() <= 500 && url.startsWith("https://") && media.isUploadedUrl(url, false);
    }

    /** 调用方已逐篇验证来源、署名及图片许可。图片缺失或格式不符时回到平台配图流程。 */
    String original(JsonNode item, String domain, UUID operator) {
        try {
            if (item.hasNonNull("imageUrl")) {
                String url = item.get("imageUrl").textValue();
                if (platform(url)) return url;
                // 同域地址仅作来源校验，原图字节必须由已配置的 HTTPS 供稿接口内联提供。
                NewsSelectionPolicy.link(url, domain);
            }
            String encoded = item.path("imageBase64").textValue();
            if (encoded == null || encoded.isBlank() || encoded.length() > LicensedFeed.MAX_BYTES) return null;
            var png = decode(Base64.getDecoder().decode(encoded));
            if (png == null || png.length > OpsMediaService.MAX_IMAGE_BYTES) return null;
            var saved = media.upload(png, new OpsActor(operator, "授权供稿原图"));
            return saved != null && platform(saved.url()) ? saved.url() : null;
        } catch (IOException | RuntimeException invalid) {
            LOG.info("供稿原图不可用，{}", invalid.getClass().getSimpleName());
            return null;
        }
    }

    private static byte[] decode(byte[] data) throws IOException {
        try (var stream = new MemoryCacheImageInputStream(new ByteArrayInputStream(data))) {
            var readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) return null;
            var reader = readers.next();
            try {
                var format = reader.getFormatName();
                if (!"jpeg".equalsIgnoreCase(format) && !"png".equalsIgnoreCase(format)) return null;
                reader.setInput(stream, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 4096 || height > 4096 || (long) width * height > 4_194_304) {
                    return null;
                }
                // 仅转存解码后的一帧，不信任原文件尾部、EXIF、附加文本或其它嵌入内容。
                var pixels = reader.read(0);
                var result = new ByteArrayOutputStream();
                return ImageIO.write(pixels, "png", result) ? result.toByteArray() : null;
            } finally {
                reader.dispose();
            }
        }
    }
}
