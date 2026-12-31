package com.lowaltitude.inspection.activity.application.contest;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;

/** Optional previews only. Keep the operator's original available even if a PDF cannot be rendered. */
final class ContestRulePages {
    private static final int MAX_PAGES = 200;
    private static final int LONG_EDGE = 1600;

    private ContestRulePages() {}

    static int count(byte[] pdf) {
        try (PDDocument doc = Loader.loadPDF(pdf)) {
            return allowedPages(doc);
        } catch (IOException | RuntimeException unreadable) {
            return 0;
        }
    }

    private static int allowedPages(PDDocument doc) {
        if (doc.isEncrypted()) return 0;
        int pages = doc.getNumberOfPages();
        return pages > 0 && pages <= MAX_PAGES ? pages : 0;
    }

    static byte[] jpeg(byte[] pdf, int number) {
        try (PDDocument doc = Loader.loadPDF(pdf)) {
            if (number < 1 || number > allowedPages(doc)) return null;
            var box = doc.getPage(number - 1).getCropBox();
            float edge = Math.max(box.getWidth(), box.getHeight());
            if (!Float.isFinite(edge) || box.getWidth() < 1 || box.getHeight() < 1) return null;
            var renderer = new PDFRenderer(doc);
            renderer.setSubsamplingAllowed(true);
            BufferedImage page = renderer.renderImage(number - 1, LONG_EDGE / edge, ImageType.RGB);
            try {
                var output = new ByteArrayOutputStream();
                return ImageIO.write(page, "jpeg", output) ? output.toByteArray() : null;
            } finally {
                page.flush();
            }
        } catch (IOException | RuntimeException unreadable) {
            return null;
        }
    }
}
