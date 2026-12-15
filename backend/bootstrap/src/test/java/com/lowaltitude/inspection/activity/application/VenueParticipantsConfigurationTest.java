package com.lowaltitude.inspection.activity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.experience.application.VenueParticipantPort;
import com.lowaltitude.inspection.experience.application.VenueParticipantPort.VenueParticipant;
import com.lowaltitude.inspection.experience.application.VenueParticipantRelation;
import org.junit.jupiter.api.Test;

/** 到馆预约的参与人就是个人报名和到馆预约共用名单与出生年月；团队临时队员不进入个人名单。 */
class VenueParticipantsConfigurationTest {

    private static final UUID ACCOUNT = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID SELF = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID CHILD = UUID.fromString("c0000000-0000-4000-8000-000000000002");

    @Test
    void theActivityParticipantListIsHandedOverWithBirthMonthsAsDates() {
        ActivityEnrollmentService enrollments = mock(ActivityEnrollmentService.class);
        UUID adult = UUID.randomUUID();
        when(enrollments.listParticipants(ACCOUNT, "王女士", null)).thenReturn(new ParticipantListView(List.of(
                new ParticipantView(SELF, ParticipantRelation.SELF, "王女士", null, null, false, null, null),
                new ParticipantView(CHILD, ParticipantRelation.CHILD, "小明", "2016-05", 10, true, null, null),
                new ParticipantView(adult, ParticipantRelation.ADULT_COMPANION, "王宁", "1996-11", 30, false, null, "FRIEND"),
                new ParticipantView(UUID.randomUUID(), ParticipantRelation.MEMBER, "队员", "2000-01", 26, false, null, null))));
        VenueParticipantPort port = new VenueParticipantsConfiguration().venueParticipantPort(enrollments);

        assertThat(port.participants(ACCOUNT, "王女士")).containsExactly(
                new VenueParticipant(SELF, VenueParticipantRelation.SELF, "王女士", null, null),
                new VenueParticipant(CHILD, VenueParticipantRelation.CHILD, "小明", LocalDate.parse("2016-05-01"), null),
                new VenueParticipant(adult, VenueParticipantRelation.ADULT_COMPANION, "王宁", LocalDate.parse("1996-11-01"), "FRIEND"));
    }
}
