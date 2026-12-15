-- 视频分享口令（契约 contracts/openapi-content.yaml 1.5.0）：每条视频一个固定的短口令，分享文字里写成 ¥口令¥。
-- 别人复制这段话打开 App，App 用口令查到是哪条视频。口令只对应视频，不记分享的人。
CREATE TABLE content_video_share_code (
    code varchar(16) PRIMARY KEY CHECK (code ~ '^[A-Za-z0-9]{6,16}$'),
    video_id uuid NOT NULL UNIQUE REFERENCES content_article(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);
