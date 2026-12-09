package com.lowaltitude.inspection.opsimport.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.List;

import org.junit.jupiter.api.Test;

class CsvReaderTest {

    @Test
    void readsQuotedCellsCommasNewlinesAndTheExcelBom() {
        byte[] content = ("﻿a,b,c\r\n1,\"x, y\",\"第一行\n第二行\"\r\n\r\n2,\"他说\"\"好\"\"\",\n")
                .getBytes(StandardCharsets.UTF_8);

        List<CsvReader.Line> lines = CsvReader.read(content);

        assertThat(lines.get(0).cells()).containsExactly("a", "b", "c");
        assertThat(lines.get(1).number()).isEqualTo(2);
        assertThat(lines.get(1).cells()).containsExactly("1", "x, y", "第一行\n第二行");
        assertThat(lines.get(2).blank()).isTrue();
        // 跨行的格之后，行号接着数。
        assertThat(lines.get(3).number()).isEqualTo(5);
        assertThat(lines.get(3).cells()).containsExactly("2", "他说\"好\"", "");
    }

    @Test
    void rejectsBrokenQuotesAndFilesThatAreNotUtf8() {
        assertThatThrownBy(() -> CsvReader.read("a,\"b\nc".getBytes(StandardCharsets.UTF_8)))
                .hasMessageContaining("没有闭合");
        assertThatThrownBy(() -> CsvReader.read("a,b\"c\"".getBytes(StandardCharsets.UTF_8)))
                .hasMessageContaining("引号");
        assertThatThrownBy(() -> CsvReader.read("名称".getBytes(java.nio.charset.Charset.forName("GBK"))))
                .hasMessageContaining("UTF-8");
    }

    @Test
    void rejectsGbkFilesWhoseBytesCollideWithTwoByteUtf8WhileAllowingValidUtf8() {
        java.nio.charset.Charset gbk = java.nio.charset.Charset.forName("GBK");
        for (String collidingWord : List.of("前途", "平台", "篇位", "山省", "唯一", "鲁", "鲁路", "微微")) {
            byte[] gbkCsv = ("organization_code,organization_name\r\nORG-1," + collidingWord + "\r\n").getBytes(gbk);
            assertThatThrownBy(() -> CsvReader.read(gbkCsv))
                    .as("GBK colliding word: " + collidingWord)
                    .isInstanceOf(CsvReader.CsvException.class)
                    .hasMessageContaining("UTF-8")
                    .hasMessageContaining("GBK");
        }

        // 无 BOM 的真实 UTF-8 中文 CSV（含常用符号）正常放行
        List<CsvReader.Line> utf8NoBom = CsvReader.read(
                "code,name,spec\nORG-1,前途无人机·东营店,360°避障|±1.5cm|400×300mm|Φ12mm|50Ω\n"
                        .getBytes(StandardCharsets.UTF_8));
        assertThat(utf8NoBom.get(1).cells()).containsExactly("ORG-1", "前途无人机·东营店", "360°避障|±1.5cm|400×300mm|Φ12mm|50Ω");

        // 无 BOM 的纯英文+技术符号参数表（不含汉字，含带空格的乘号/正负号及 3 字节箭头/数学符号）正常放行
        List<CsvReader.Line> techOnlyNoBom = CsvReader.read(
                "ref,fov,accuracy,size,port,latency\nP1,360°,± 1.5 cm,400 × 300 mm,USB-C → HDMI,≤ 50 ms\n"
                        .getBytes(StandardCharsets.UTF_8));
        assertThat(techOnlyNoBom.get(1).cells())
                .containsExactly("P1", "360°", "± 1.5 cm", "400 × 300 mm", "USB-C → HDMI", "≤ 50 ms");

        // 带 UTF-8 BOM 的非汉字外文名称正常放行
        List<CsvReader.Line> utf8WithBom = CsvReader.read(
                "\uFEFFcode,name\r\nORG-2,Café Aero\r\n".getBytes(StandardCharsets.UTF_8));
        assertThat(utf8WithBom.get(1).cells()).containsExactly("ORG-2", "Café Aero");
    }
}
