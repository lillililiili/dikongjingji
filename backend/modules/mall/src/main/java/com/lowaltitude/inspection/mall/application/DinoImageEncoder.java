package com.lowaltitude.inspection.mall.application;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.FloatBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Map;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

/** DINOv2 Small，模型只读本地文件，首次使用时才初始化。查询和商品图片使用同一套预处理。 */
final class DinoImageEncoder implements AutoCloseable {
    private static final int SIDE = 224;
    private static final int AREA = SIDE * SIDE;
    private static final int DIMENSIONS = 384;
    private final Path model;
    private OrtSession session;

    DinoImageEncoder(Path model) {
        this.model = model;
    }

    // 先读文件头和尺寸，再做采样解码。不能让很小的压缩包在内存中膨胀为超大位图。
    static BufferedImage decode(byte[] bytes, boolean catalog) {
        if (bytes == null || bytes.length == 0 || bytes.length > 8 * 1024 * 1024) {
            throw new IllegalArgumentException("invalid image size");
        }
        try (var in = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) throw new IllegalArgumentException("unknown image");
            var reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                if (!format.equals("jpeg") && !format.equals("png") && !(catalog && format.equals("webp"))) {
                    throw new IllegalArgumentException("unsupported image");
                }
                reader.setInput(in, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (Math.min(width, height) < 16 || Math.max(width, height) > 12000
                        || (long) width * height > 32_000_000L) {
                    throw new IllegalArgumentException("invalid image dimensions");
                }
                var options = reader.getDefaultReadParam();
                int step = Math.max(1, Math.max(width, height) / 768);
                options.setSourceSubsampling(step, step, 0, 0);
                return reader.read(0, options);
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException failure) {
            throw new IllegalArgumentException("invalid image", failure);
        }
    }

    private synchronized OrtSession session() throws OrtException {
        if (session == null) {
            if (!Files.isRegularFile(model)) throw new MallImageSearchService.Unavailable();
            try (var options = new OrtSession.SessionOptions()) {
                options.setIntraOpNumThreads(2);
                session = OrtEnvironment.getEnvironment().createSession(model.toString(), options);
            }
        }
        return session;
    }

    float[] encode(BufferedImage image) {
        float[] input = pixels(image);
        if (input == null) return null;
        try {
            var modelSession = session();
            try (var tensor = OnnxTensor.createTensor(OrtEnvironment.getEnvironment(),
                    FloatBuffer.wrap(input), new long[]{1, 3, SIDE, SIDE});
                 var output = modelSession.run(Map.of("pixel_values", tensor))) {
                // 第一个 token 汇总整张图；其余 token 描述局部图块。
                var features = ((OnnxTensor) output.get(0)).getFloatBuffer();
                float[] vector = new float[DIMENSIONS];
                features.get(vector);
                double norm = 0;
                for (float value : vector) norm += value * value;
                norm = Math.sqrt(norm);
                if (!Double.isFinite(norm) || norm == 0) throw new MallImageSearchService.Unavailable();
                for (int i = 0; i < vector.length; i++) vector[i] /= (float) norm;
                return vector;
            }
        } catch (OrtException | LinkageError failure) {
            throw new MallImageSearchService.Unavailable(failure);
        }
    }

    private static float[] pixels(BufferedImage image) {
        var square = new BufferedImage(SIDE, SIDE, BufferedImage.TYPE_INT_RGB);
        var graphics = square.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            double scale = 256.0 / Math.min(image.getWidth(), image.getHeight());
            int width = (int) Math.round(image.getWidth() * scale);
            int height = (int) Math.round(image.getHeight() * scale);
            graphics.drawImage(image, (SIDE - width) / 2, (SIDE - height) / 2, width, height, Color.WHITE, null);
        } finally {
            graphics.dispose();
        }
        float[] input = new float[3 * AREA];
        int min = 765;
        int max = 0;
        for (int i = 0; i < AREA; i++) {
            int rgb = square.getRGB(i % SIDE, i / SIDE);
            int red = (rgb >>> 16) & 255;
            int green = (rgb >>> 8) & 255;
            int blue = rgb & 255;
            min = Math.min(min, red + green + blue);
            max = Math.max(max, red + green + blue);
            input[i] = (red / 255f - 0.485f) / 0.229f;
            input[i + AREA] = (green / 255f - 0.456f) / 0.224f;
            input[i + 2 * AREA] = (blue / 255f - 0.406f) / 0.225f;
        }
        return max - min < 24 ? null : input;
    }

    @Override
    public synchronized void close() throws OrtException {
        if (session != null) session.close();
        session = null;
    }
}
