-- 2026-12-08 用户要求把线上仿真留下的列彻底删掉。V016 已经删掉仿真项目和成绩、把类型收窄到录播、试用、试听，
-- 但列还在，只用 CHECK 压成空值；代码已经不读不写这些列。
--
-- 1. 项目表：去掉仿真模板列（列上的 CHECK 随列删除）。
ALTER TABLE experience_item
    DROP COLUMN simulation_template;

-- 2. 记录表只剩试用、试听（kind = 'TRIAL'）：仿真成绩的六列和补交成绩用的幂等键、请求摘要一起删掉。
--    列上的 CHECK 和 UNIQUE (account_id, idempotency_key) 随列删除；ck_experience_record_trial 原来要求这些列为空，
--    重建成只管试用的起止时间。
ALTER TABLE experience_record
    DROP CONSTRAINT ck_experience_record_trial,
    DROP COLUMN outcome,
    DROP COLUMN score,
    DROP COLUMN duration_seconds,
    DROP COLUMN levels_completed,
    DROP COLUMN levels_total,
    DROP COLUMN mistakes,
    DROP COLUMN idempotency_key,
    DROP COLUMN request_hash,
    ADD CONSTRAINT ck_experience_record_trial CHECK (
        expires_at IS NOT NULL AND expires_at > started_at
        AND (ended_at IS NULL OR (ended_at >= started_at AND ended_at <= expires_at))
    );
