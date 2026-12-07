-- 2026-12-06 用户决定删掉“线上仿真”：体验类型 SIMULATION、App 内的两个仿真任务模板（ROBOT_OBSTACLE、DRONE_HOVER）
-- 和仿真成绩都不再是产品的一部分（契约 openapi-experience.yaml 1.6.0、openapi-ops-experience-items.yaml 1.3.0）。
--
-- 为什么硬删：V013 的软删（status = 'DELETED'）只给从没发布过的草稿，而且留下 type = 'SIMULATION' 的行就收不紧
-- type 的 CHECK；仿真项目和成绩删掉以后也没有任何页面能读到。引用 experience_item 的只有本模块的
-- experience_record 和 experience_item_change（都是 ON DELETE RESTRICT），按先子后父的顺序删。
-- 课程模块的 course.simulation_item_id 只存 ID、没有外键，由课程迁移 V006 自己删列，和本迁移先后无关。

-- 1. 仿真成绩，以及仿真项目下的任何记录。
DELETE FROM experience_record
WHERE kind = 'SIMULATION'
   OR experience_id IN (SELECT id FROM experience_item WHERE type = 'SIMULATION');

-- 2. 仿真项目的改动记录和项目本身。
DELETE FROM experience_item_change
WHERE experience_id IN (SELECT id FROM experience_item WHERE type = 'SIMULATION');
DELETE FROM experience_item WHERE type = 'SIMULATION';

-- 3. 项目表：去掉模板列（列上的 CHECK 随列删除），类型收窄到剩下的三种。
ALTER TABLE experience_item
    DROP CONSTRAINT ck_experience_item_template_type,
    DROP COLUMN simulation_template,
    DROP CONSTRAINT experience_item_type_check,
    ADD CONSTRAINT experience_item_type_check
        CHECK (type IN ('RECORDED_DEMO', 'SOFTWARE_TRIAL', 'COURSE_TRIAL'));

-- 4. 记录快照（V009）不再带 simulationTemplate：函数体是文本，删列后必须重建，否则插入记录时触发器报错。
CREATE OR REPLACE FUNCTION experience_item_snapshot(i experience_item) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('type', i.type, 'title', i.title, 'coverUrl', i.cover_url, 'productId', i.product_id)
$$;
UPDATE experience_record SET item_snapshot = item_snapshot - 'simulationTemplate'
WHERE item_snapshot ? 'simulationTemplate';

-- 5. 记录表只剩试用、试听（kind = 'TRIAL'）：成绩列、幂等键和它们的约束一起删掉，试用的约束改成对每一行都成立。
ALTER TABLE experience_record
    DROP CONSTRAINT ck_experience_record_simulation,
    DROP CONSTRAINT ck_experience_record_trial,
    DROP COLUMN outcome,
    DROP COLUMN score,
    DROP COLUMN duration_seconds,
    DROP COLUMN levels_completed,
    DROP COLUMN levels_total,
    DROP COLUMN mistakes,
    DROP COLUMN idempotency_key,
    DROP COLUMN request_hash,
    DROP CONSTRAINT experience_record_kind_check,
    ADD CONSTRAINT experience_record_kind_check CHECK (kind = 'TRIAL'),
    ADD CONSTRAINT ck_experience_record_trial CHECK (
        expires_at IS NOT NULL AND expires_at > started_at
        AND (ended_at IS NULL OR (ended_at >= started_at AND ended_at <= expires_at))
    );
