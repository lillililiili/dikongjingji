package com.lowaltitude.inspection.demand.application;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class CrewDemandTest {
    @Test
    void publicRequestCarriesTheRequestedTeamEvenWithoutNotes() {
        assertThat(CrewDemandController.note(false, 1, null)).isEqualTo("期望作业人数 1 人");
        assertThat(CrewDemandController.note(false, 20, "按日交付")).isEqualTo("期望作业人数 20 人\n按日交付");
        assertThat(CrewDemandController.note(false, 20, "甲".repeat(488))).hasSizeLessThanOrEqualTo(500);
    }

    @Test
    void directedRequestRecordsTeamOnItsArrangementAndPreservesOriginalNotes() {
        assertThat(CrewDemandController.note(true, 2, "保留全部要求")).isEqualTo("保留全部要求");
        assertThat(CrewDemandController.note(true, 2, null)).isNull();
    }
}
