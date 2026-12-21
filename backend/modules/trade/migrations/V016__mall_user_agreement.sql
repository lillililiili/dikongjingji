-- 历史订单和其他业务来源没有这项快照。不得由现行协议反推历史确认。
ALTER TABLE trade_order ADD COLUMN user_agreement_version varchar(40);
