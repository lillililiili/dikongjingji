-- 成年同行人进入常用名单和个人报名，无需监护授权。既有参与人及其凭证保留原来的关系。
ALTER TABLE activity_participant
    DROP CONSTRAINT activity_participant_relation_check,
    DROP CONSTRAINT ck_activity_participant_birth_month,
    DROP CONSTRAINT ck_activity_participant_guardian,
    ADD CONSTRAINT activity_participant_relation_check
        CHECK (relation IN ('SELF', 'CHILD', 'ADULT_COMPANION', 'MEMBER')),
    ADD CONSTRAINT ck_activity_participant_birth_month
        CHECK ((relation <> 'SELF') = (birth_month IS NOT NULL)
               OR (status = 'DELETED' AND birth_month IS NULL)),
    ADD CONSTRAINT ck_activity_participant_guardian
        CHECK (relation = 'SELF'
               OR (relation IN ('CHILD', 'MEMBER') AND guardian_confirmed_at IS NOT NULL)
               OR (relation = 'ADULT_COMPANION' AND guardian_confirmed_at IS NULL));

-- 同一常用参与人只能保存一次，包括之前以子女身份添加、后来已成年的参与人。
CREATE UNIQUE INDEX uq_activity_participant_companion
    ON activity_participant (owner_id, name, birth_month)
    WHERE relation IN ('CHILD', 'ADULT_COMPANION') AND status = 'ACTIVE';
DROP INDEX uq_activity_participant_child;

ALTER TABLE activity_enrollment_ticket
    DROP CONSTRAINT activity_enrollment_ticket_participant_relation_check,
    ADD CONSTRAINT activity_enrollment_ticket_participant_relation_check
        CHECK (participant_relation IN ('SELF', 'CHILD', 'ADULT_COMPANION', 'MEMBER'));
ALTER TABLE activity_waitlist_member
    DROP CONSTRAINT activity_waitlist_member_participant_relation_check,
    ADD CONSTRAINT activity_waitlist_member_participant_relation_check
        CHECK (participant_relation IN ('SELF', 'CHILD', 'ADULT_COMPANION'));
