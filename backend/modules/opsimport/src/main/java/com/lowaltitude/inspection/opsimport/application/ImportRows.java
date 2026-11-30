package com.lowaltitude.inspection.opsimport.application;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.lowaltitude.inspection.opsimport.application.ImportTables.Row;

/** 装配记录时共用的几个小工具。 */
final class ImportRows {

    private ImportRows() {
    }

    static Map<String, List<Row>> group(List<Row> rows, String column) {
        Map<String, List<Row>> grouped = new LinkedHashMap<>();
        for (Row row : rows) {
            grouped.computeIfAbsent(row.get(column), ignored -> new ArrayList<>()).add(row);
        }
        return grouped;
    }

    static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    static Double decimal(Row row, String column) {
        return row.has(column) ? Double.valueOf(row.get(column)) : null;
    }
}
