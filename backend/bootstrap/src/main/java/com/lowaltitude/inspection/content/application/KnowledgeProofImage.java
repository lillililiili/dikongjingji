package com.lowaltitude.inspection.content.application;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

import org.springframework.web.multipart.MultipartFile;

/** 只接收本地图片。校验后用像素重新编码，不保留原文件名、EXIF 或嵌入内容。 */
final class KnowledgeProofImage {
    private KnowledgeProofImage() {}

    static byte[] encode(MultipartFile file) {
        if (file == null || file.isEmpty() || file.getSize() > 5 * 1024 * 1024) {
            throw new IllegalArgumentException("invalid proof size");
        }
        try (var stream = file.getInputStream(); var input = new MemoryCacheImageInputStream(stream)) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new IllegalArgumentException("invalid proof format");
            var reader = readers.next();
            try {
                String format = reader.getFormatName();
                if (!"JPEG".equalsIgnoreCase(format) && !"PNG".equalsIgnoreCase(format)) {
                    throw new IllegalArgumentException("invalid proof format");
                }
                reader.setInput(input, true, true);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 12000 || height > 12000 || (long) width * height > 25000000) {
                    throw new IllegalArgumentException("invalid proof dimensions");
                }
                int step = (Math.max(width, height) + 2399) / 2400;
                var params = reader.getDefaultReadParam();
                params.setSourceSubsampling(step, step, 0, 0);
                var pixels = reader.read(0, params);
                var output = new BufferedImage(pixels.getWidth(), pixels.getHeight(), BufferedImage.TYPE_INT_RGB);
                var graphics = output.createGraphics();
                try {
                    graphics.drawImage(pixels, 0, 0, Color.WHITE, null);
                } finally {
                    graphics.dispose();
                }
                var buffer = new ByteArrayOutputStream();
                try (var encoded = new MemoryCacheImageOutputStream(buffer)) {
                    if (!ImageIO.write(output, "jpeg", encoded)) throw new IllegalArgumentException("proof not encoded");
                }
                return buffer.toByteArray();
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException invalid) {
            throw new IllegalArgumentException("invalid proof");
        }
    }
}
