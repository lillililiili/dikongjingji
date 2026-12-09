-- 预约保留报名时的参与人关系；已有本人和子女快照无需重写。
ALTER TABLE venue_booking_participant
    DROP CONSTRAINT venue_booking_participant_participant_relation_check,
    ADD CONSTRAINT venue_booking_participant_participant_relation_check
        CHECK (participant_relation IN ('SELF', 'CHILD', 'ADULT_COMPANION'));
