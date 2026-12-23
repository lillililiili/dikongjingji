package com.lowaltitude.inspection.identity.application;

import java.util.Collection;
import java.util.List;
import java.util.TreeSet;

/** 企业可多选的经营身份。采购成员不在此处授权。 */
public enum BusinessKind {
    MERCHANT("商家"), SERVICE_PROVIDER("服务商"), ACTIVITY_ORGANIZER("活动主办方"), VENUE_OPERATOR("场馆运营方");

    final String label;

    BusinessKind(String label) { this.label = label; }

    static BusinessKind require(String code) {
        if (code == null) throw new IllegalArgumentException("business identity is required");
        return valueOf(code);
    }

    static List<String> requested(Collection<String> codes) {
        if (codes == null || codes.isEmpty() || codes.size() > values().length) {
            throw new IllegalArgumentException("select business identities");
        }
        var result = new TreeSet<String>();
        for (String code : codes) {
            if (!result.add(require(code).name())) throw new IllegalArgumentException("duplicate business identity");
        }
        return List.copyOf(result);
    }
}
