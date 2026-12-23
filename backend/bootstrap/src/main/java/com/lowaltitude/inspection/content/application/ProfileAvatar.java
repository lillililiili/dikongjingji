package com.lowaltitude.inspection.content.application;

import java.awt.Color;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

import com.lowaltitude.inspection.ops.media.OpsMediaService;
import org.springframework.web.multipart.MultipartFile;

/** 只解码 JPEG / PNG 并从像素重新生成头像，不保留原文件、定位和其他元数据。 */
final class ProfileAvatar {
    private ProfileAvatar() {}

    static byte[] encode(MultipartFile file) {
        if (file == null || file.isEmpty() || file.getSize() > OpsMediaService.MAX_IMAGE_BYTES) {
            throw new IllegalArgumentException("invalid avatar size");
        }
        try (var stream = file.getInputStream(); var input = new MemoryCacheImageInputStream(stream)) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new IllegalArgumentException("invalid avatar");
            var reader = readers.next();
            try {
                String type = reader.getFormatName();
                if (!"JPEG".equalsIgnoreCase(type) && !"PNG".equalsIgnoreCase(type)) {
                    throw new IllegalArgumentException("invalid avatar format");
                }
                reader.setInput(input, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 16384 || height > 16384 || (long) width * height > 50_000_000) {
                    throw new IllegalArgumentException("invalid avatar dimensions");
                }
                int side = Math.min(width, height);
                int step = Math.max(1, side / 512);
                var params = reader.getDefaultReadParam();
                params.setSourceRegion(new Rectangle((width - side) / 2, (height - side) / 2, side, side));
                params.setSourceSubsampling(step, step, 0, 0);
                var source = reader.read(0, params);
                int size = Math.min(side, 512);
                var result = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
                var graphics = result.createGraphics();
                try {
                    graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                    graphics.drawImage(source, 0, 0, size, size, Color.WHITE, null);
                } finally {
                    graphics.dispose();
                }
                var buffer = new ByteArrayOutputStream();
                ImageIO.write(result, "jpeg", buffer);
                return buffer.toByteArray();
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException invalid) {
            throw new IllegalArgumentException("invalid avatar");
        }
    }
}
