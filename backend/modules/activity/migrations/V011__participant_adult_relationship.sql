-- 保留报名、年龄校验和名额限制使用的 relation，旧名单不猜测与账号持有人的具体关系。
ALTER TABLE activity_participant
    ADD COLUMN adult_relationship varchar(24),
    ADD CONSTRAINT ck_activity_participant_adult_relationship CHECK (
        adult_relationship IS NULL OR (
            relation = 'ADULT_COMPANION'
            AND adult_relationship IN ('FRIEND', 'SPOUSE', 'PARENT', 'ADULT_CHILD', 'RELATIVE', 'COLLEAGUE', 'OTHER')
        )
    );
