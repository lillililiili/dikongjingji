-- 旧稿（包括仍在待审的）继续走人工，不对历史稿件自动放行。
ALTER TABLE content_video_submission
    ADD COLUMN review_mode varchar(8) NOT NULL DEFAULT 'MANUAL' CHECK (review_mode IN ('AUTO', 'MANUAL')),
    ADD COLUMN review_reason varchar(16) CHECK (review_reason IN ('RISK', 'UNAVAILABLE', 'TIMEOUT')),
    ADD COLUMN review_task_id varchar(128),
    ADD COLUMN review_next_at timestamptz,
    ADD COLUMN review_claim_id uuid,
    ADD CONSTRAINT ck_video_review_queue CHECK (
        (review_mode = 'AUTO' AND status = 'PENDING') = (review_next_at IS NOT NULL)
    );

CREATE INDEX idx_video_review_due ON content_video_submission (review_next_at, id)
    WHERE status = 'PENDING' AND review_mode = 'AUTO';
