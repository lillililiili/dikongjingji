-- 飞手未排期前没有任务编号。邀请提醒只送到本人的工作名片，点击后按当前身份重查。
ALTER TABLE circle_notice DROP CONSTRAINT circle_notice_kind_check;
ALTER TABLE circle_notice ADD CONSTRAINT circle_notice_kind_check
    CHECK (kind IN ('LIKE','FOLLOW','COMMENT','REPLY','APPROVE','REJECT','HIDE','BAN','RESOLVE','CREW'));
