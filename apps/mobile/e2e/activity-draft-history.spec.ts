import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { databaseAvailable, psql } from './support/trade-fixtures'

test('活动升级后仅保留始终为草稿的删除资格，导入回草稿也不能重置历史', () => {
  test.skip(!databaseAvailable(), '需要独立 PostgreSQL 测试库')
  const migration = readFileSync(resolve(__dirname,
    '../../../backend/modules/activity/migrations/V008__activity_draft_history.sql'), 'utf8')
  const schema = 'test_activity_history_' + randomUUID().replaceAll('-', '')
  const eligible = psql(`
    BEGIN;
    CREATE SCHEMA ${schema};
    SET LOCAL search_path TO ${schema};
    CREATE TABLE activity(id text PRIMARY KEY, status text, first_published_at timestamptz,
                          created_at timestamptz DEFAULT '2026-01-01');
    CREATE TABLE activity_ops_change(activity_id text, action text, summary text,
                                     subject_type text DEFAULT 'ACTIVITY', changed_at timestamptz DEFAULT '2026-01-01');
    INSERT INTO activity(id,status) VALUES ('old_published','PUBLISHED'),('unknown','DRAFT'),('editor','DRAFT'),
      ('imported','DRAFT'),('published_then_draft','DRAFT'),('ambiguous_import','DRAFT');
    INSERT INTO activity_ops_change(activity_id,action,summary) VALUES
      ('editor','CREATE','新建草稿'),('imported','IMPORT','批量导入（示例）新建活动“示例”，状态 DRAFT'),
      ('published_then_draft','CREATE','新建草稿'),('published_then_draft','PUBLISH','上线'),
      ('ambiguous_import','CREATE','新建草稿'),('ambiguous_import','IMPORT',repeat('字',200));
    ${migration}
    INSERT INTO activity(id,status) VALUES ('new_draft','DRAFT'),('new_offline','OFFLINE'),('published_again','DRAFT');
    UPDATE activity SET status='PUBLISHED' WHERE id='published_again';
    INSERT INTO activity(id,status) VALUES ('old_published','DRAFT'),('unknown','DRAFT'),('new_offline','DRAFT'),
      ('published_again','DRAFT'),('new_draft','DRAFT') ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status;
    SELECT id FROM activity WHERE status='DRAFT' AND draft_only_since_creation ORDER BY id;
    ROLLBACK;`)
  expect(eligible.split('\n')).toEqual(['editor', 'imported', 'new_draft'])
})
