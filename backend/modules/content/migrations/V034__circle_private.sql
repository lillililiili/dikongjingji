-- 私信使用圈内双方的标识。私信图片与可公开图片在上传时分开，后续不能互用。
ALTER TABLE circle_media ADD COLUMN private_message boolean NOT NULL DEFAULT false;
CREATE TABLE circle_message (
    id uuid PRIMARY KEY,
    sender_id uuid NOT NULL REFERENCES circle_profile,
    recipient_id uuid NOT NULL REFERENCES circle_profile,
    body varchar(1000) NOT NULL DEFAULT '',
    image text NOT NULL DEFAULT '',
    contact_confirmed boolean NOT NULL DEFAULT false,
    request_id uuid NOT NULL,
    read_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (sender_id<>recipient_id),
    CHECK (btrim(body)<>'' OR image<>''),
    CHECK (NOT contact_confirmed OR (length(body) BETWEEN 1 AND 100 AND image='')),
    UNIQUE(sender_id,request_id)
);
CREATE INDEX circle_messages_in ON circle_message(recipient_id,sender_id,created_at DESC,id);
CREATE INDEX circle_messages_out ON circle_message(sender_id,recipient_id,created_at DESC,id);
CREATE INDEX circle_messages_unread ON circle_message(recipient_id,sender_id) WHERE read_at IS NULL;
CREATE INDEX circle_messages_image ON circle_message(image,recipient_id) WHERE image<>'';

-- 举报只存被举报消息的必要片段，运营列表不连接整段会话。
ALTER TABLE circle_report
    ADD COLUMN message_id uuid REFERENCES circle_message,
    ADD COLUMN evidence_image text NOT NULL DEFAULT '',
    DROP CONSTRAINT circle_report_target_type_check,
    DROP CONSTRAINT circle_report_check1,
    ADD CONSTRAINT circle_report_types CHECK (target_type IN ('POST','COMMENT','USER','MESSAGE')),
    ADD CONSTRAINT circle_report_object CHECK (
        ((target_type IN ('POST','COMMENT'))=(post_id IS NOT NULL))
        AND ((target_type='COMMENT')=(comment_id IS NOT NULL))
        AND ((target_type='MESSAGE')=(message_id IS NOT NULL))
        AND (target_type='MESSAGE' OR evidence_image=''));
CREATE UNIQUE INDEX circle_open_report_item ON circle_report(reporter_id,target_type,coalesce(message_id,comment_id,post_id,target_id))
    WHERE status='OPEN';
DROP INDEX circle_open_report;
