package com.lowaltitude.inspection.support.application;

import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PublishedAgreementControllerTest {
    @Test void returnsNotFoundWhenNoBodyHasBeenPublished() {
        var controller = new PublishedAgreementController(mock(AgreementMapper.class));
        assertThat(controller.published("PRIVACY_POLICY").getStatusCode().value()).isEqualTo(404);
    }

    @Test void servesVersionDateAndPlainTextReadFromStoreInSectionOrder() {
        LocalDate date = LocalDate.of(2026, 11, 20);
        var mapper = mock(AgreementMapper.class);
        when(mapper.published("USER_AGREEMENT")).thenReturn(List.of(
                new AgreementMapper.SectionRow("测试文档", "v2", date, "第一章", "第一段\n第二段"),
                new AgreementMapper.SectionRow("测试文档", "v2", date, "第二章", "末段")));
        var response = new PublishedAgreementController(mapper).published("USER_AGREEMENT");
        assertThat(response.getBody()).isEqualTo(new PublishedAgreementController.Document("测试文档", "v2", date,
                List.of(new PublishedAgreementController.Section("第一章", "第一段\n第二段"),
                        new PublishedAgreementController.Section("第二章", "末段"))));
    }
}
