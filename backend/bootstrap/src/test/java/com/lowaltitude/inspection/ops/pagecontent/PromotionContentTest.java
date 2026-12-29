package com.lowaltitude.inspection.ops.pagecontent;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

class PromotionContentTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void preV2RevisionKeepsItsExistingOrder() throws Exception {
        var old = json.readValue("""
                {"layout":"CARD","tone":"SKY","targetType":"PRODUCT","targetId":"abc"}
                """, PromotionContent.class);
        assertThat(old.normalized().pinned()).isFalse();
    }

    @Test
    void pinnedSurvivesNormalizationMediaResolutionAndVersionStorage() throws Exception {
        var draft = json.readValue("""
                {"layout":"CARD","tone":"SUN","targetType":"PRODUCT","targetId":"abc","pinned":true}
                """, PromotionContent.class);
        var saved = draft.normalized().withImage("product-cover");
        var restored = json.readValue(json.writeValueAsBytes(saved), PromotionContent.class);
        assertThat(restored.pinned()).isTrue();
        assertThat(restored).isEqualTo(saved);
    }
}
