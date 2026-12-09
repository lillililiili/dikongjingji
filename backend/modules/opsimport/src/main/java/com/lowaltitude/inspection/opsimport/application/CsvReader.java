package com.lowaltitude.inspection.opsimport.application;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * 读模板 CSV（RFC 4180：逗号分隔，双引号包住的格里可以有逗号、换行，两个双引号表示一个）。必须是 UTF-8，可以带 BOM
 * （Excel、WPS 另存为“CSV UTF-8”时会带）。不认识的编码、引号没闭合时抛 {@link CsvException}，由预检记成整个文件的问题。
 */
final class CsvReader {

    private CsvReader() {
    }

    /** 读出全部行（包括表头）；每行是一组格，行号从 1 开始，跨行的格按它开始的那一行算。 */
    static List<Line> read(byte[] content) {
        String text = decode(content);
        if (text.startsWith("﻿")) {
            text = text.substring(1);
        }
        List<Line> lines = new ArrayList<>();
        List<String> cells = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean quoted = false;
        boolean cellWasQuoted = false;
        int lineNumber = 1;
        int lineStart = 1;
        int i = 0;
        while (i < text.length()) {
            char c = text.charAt(i);
            if (quoted) {
                if (c == '"') {
                    if (i + 1 < text.length() && text.charAt(i + 1) == '"') {
                        cell.append('"');
                        i += 2;
                        continue;
                    }
                    quoted = false;
                } else {
                    if (c == '\n') {
                        lineNumber++;
                    }
                    if (c != '\r') {
                        cell.append(c);
                    }
                }
                i++;
                continue;
            }
            switch (c) {
                case '"' -> {
                    if (cell.isEmpty() && !cellWasQuoted) {
                        quoted = true;
                        cellWasQuoted = true;
                    } else {
                        throw new CsvException("第 " + lineNumber + " 行的引号位置不对");
                    }
                }
                case ',' -> {
                    cells.add(cell.toString());
                    cell.setLength(0);
                    cellWasQuoted = false;
                }
                case '\r' -> {
                    // \r\n 当作一个换行；单独的 \r 忽略。
                }
                case '\n' -> {
                    cells.add(cell.toString());
                    lines.add(new Line(lineStart, List.copyOf(cells)));
                    cells.clear();
                    cell.setLength(0);
                    cellWasQuoted = false;
                    lineNumber++;
                    lineStart = lineNumber;
                }
                default -> {
                    if (cellWasQuoted) {
                        throw new CsvException("第 " + lineNumber + " 行引号后面还有字");
                    }
                    cell.append(c);
                }
            }
            i++;
        }
        if (quoted) {
            throw new CsvException("第 " + lineStart + " 行开始的引号没有闭合");
        }
        if (!cell.isEmpty() || !cells.isEmpty() || cellWasQuoted) {
            cells.add(cell.toString());
            lines.add(new Line(lineStart, List.copyOf(cells)));
        }
        return lines;
    }

    private static final String NOT_UTF8_MESSAGE = "不是 UTF-8 编码（用 Excel 或 WPS 另存为“CSV UTF-8”）";
    private static final String SUSPECTED_GBK_MESSAGE =
            "不是 UTF-8 编码：检测到疑似 GBK 中文乱码，请用 Excel 或 WPS 另存为“CSV UTF-8”";

    private static String decode(byte[] content) {
        boolean hasUtf8Bom = content.length >= 3
                && (content[0] & 0xFF) == 0xEF
                && (content[1] & 0xFF) == 0xBB
                && (content[2] & 0xFF) == 0xBF;
        String decoded;
        try {
            decoded = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(content))
                    .toString();
        } catch (CharacterCodingException notUtf8) {
            throw new CsvException(NOT_UTF8_MESSAGE);
        }
        if (!hasUtf8Bom && looksLikeGbkMojibake(decoded)) {
            throw new CsvException(SUSPECTED_GBK_MESSAGE);
        }
        return decoded;
    }

    /**
     * 无 BOM 的 GBK 文件若所含汉字恰好全部落在 [0xC2..0xDF]×[0x80..0xBF]（如“前途”→“ǰ;”、“通信”→“ͨЅ”），
     * 会碰巧通过 UTF-8 二进制语法解码，但解码结果全落在双字节非汉字区且整表无正常中日韩文字。
     */
    private static boolean looksLikeGbkMojibake(String text) {
        boolean hasNonAscii = false;
        boolean hasCjk = false;
        for (int i = 0; i < text.length(); ) {
            int cp = text.codePointAt(i);
            i += Character.charCount(cp);
            if (cp <= 0x7F) {
                continue;
            }
            hasNonAscii = true;
            if ((cp >= 0x80 && cp <= 0x9F) || (cp >= 0xE000 && cp <= 0xF8FF) || cp == 0xFFFD) {
                return true;
            }
            if (isCjkOrFullwidth(cp)) {
                hasCjk = true;
            }
        }
        if (!hasNonAscii || hasCjk) {
            return false;
        }
        for (int i = 0; i < text.length(); ) {
            int cp = text.codePointAt(i);
            int width = Character.charCount(cp);
            if (cp >= 0x80 && cp <= 0x07FF && !isAllowedTwoByteSymbolWithoutCjk(text, i, width, cp)) {
                return true;
            }
            i += width;
        }
        return false;
    }

    private static boolean isCjkOrFullwidth(int cp) {
        return (cp >= 0x4E00 && cp <= 0x9FFF)
                || (cp >= 0x3400 && cp <= 0x4DBF)
                || (cp >= 0x3000 && cp <= 0x303F)
                || (cp >= 0xFF00 && cp <= 0xFFEF);
    }

    private static boolean isAllowedTwoByteSymbolWithoutCjk(String text, int index, int width, int cp) {
        if (!isTechOrUnitSymbol(cp)) {
            return false;
        }
        char prev = adjacentNonSpaceInCell(text, index - 1, -1);
        char next = adjacentNonSpaceInCell(text, index + width, 1);
        return isAsciiAlnum(prev) || isAsciiAlnum(next);
    }

    private static char adjacentNonSpaceInCell(String text, int start, int step) {
        for (int i = start; i >= 0 && i < text.length(); i += step) {
            char c = text.charAt(i);
            if (c == ' ' || c == '\t') {
                continue;
            }
            if (c == ',' || c == '\r' || c == '\n' || c == '"') {
                return '\0';
            }
            return c;
        }
        return '\0';
    }

    private static boolean isTechOrUnitSymbol(int cp) {
        return switch (cp) {
            case 0x00A9, 0x00AE, 0x00B0, 0x00B1, 0x00B2, 0x00B3, 0x00B5, 0x00B7, 0x00D7, 0x00F7,
                 0x0394, 0x0398, 0x039B, 0x03A0, 0x03A3, 0x03A6, 0x03A8, 0x03A9,
                 0x03B1, 0x03B2, 0x03B3, 0x03B4, 0x03B5, 0x03B8, 0x03BB, 0x03BC,
                 0x03C0, 0x03C1, 0x03C3, 0x03C4, 0x03C6, 0x03C9 -> true;
            default -> false;
        };
    }

    private static boolean isAsciiAlnum(char c) {
        return (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
    }

    /** 一行：行号和各格（原样，没去空白）。 */
    record Line(int number, List<String> cells) {

        boolean blank() {
            return cells.stream().allMatch(value -> value.strip().isEmpty());
        }
    }

    static final class CsvException extends RuntimeException {

        CsvException(String message) {
            super(message);
        }
    }
}
