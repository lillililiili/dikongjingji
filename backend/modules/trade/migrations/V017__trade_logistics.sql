-- 单票快递跟踪独立于交易状态。签名盐与随机回调 ID 分离，出站数据从原发货快照获取。
CREATE TABLE trade_logistics (
    order_id uuid PRIMARY KEY REFERENCES trade_order_delivery(order_id) ON DELETE RESTRICT,
    subscription_id uuid NOT NULL UNIQUE,
    salt uuid NOT NULL,
    carrier_code varchar(32) NOT NULL,
    sync varchar(16) NOT NULL CHECK (sync IN ('PENDING','ACTIVE','FAILED','FINISHED','INVALID','UNSUPPORTED','DISABLED')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at timestamptz,
    synced_at timestamptz
);

CREATE INDEX trade_logistics_due ON trade_logistics(next_attempt_at) WHERE next_attempt_at IS NOT NULL;

-- 只保存由状态及行政区生成的安全描述，不留回调原文。
CREATE TABLE trade_logistics_event (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES trade_logistics(order_id) ON DELETE RESTRICT,
    occurred_at timestamptz NOT NULL,
    stage varchar(24) NOT NULL,
    description varchar(160) NOT NULL,
    priority integer NOT NULL
);

CREATE INDEX trade_logistics_latest ON trade_logistics_event(order_id, occurred_at DESC, priority DESC, id);
