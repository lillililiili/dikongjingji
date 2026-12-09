-- V015：退货退款售后单绑定订单商品行与退货/入库件数（支撑按件退货与按件精准回补库存）。
CREATE TABLE trade_aftersale_line (
    aftersale_id uuid NOT NULL REFERENCES trade_aftersale(id) ON DELETE RESTRICT,
    order_line_id uuid NOT NULL REFERENCES trade_order_line(id) ON DELETE RESTRICT,
    offer_id uuid NOT NULL,
    return_quantity integer NOT NULL CHECK (return_quantity >= 1 AND return_quantity <= 99),
    -- 商家确认收货前为 NULL；确认收货时填入完好可入库件数（0..return_quantity）；10天超时自动退款保持 NULL 不自动回库
    restock_quantity integer CHECK (restock_quantity IS NULL OR (restock_quantity >= 0 AND restock_quantity <= return_quantity)),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (aftersale_id, order_line_id)
);

COMMENT ON TABLE trade_aftersale_line IS '退货退款售后单的商品明细行（记录买家申请退回件数与商家验收可入库件数）';
COMMENT ON COLUMN trade_aftersale_line.return_quantity IS '买家本次申请退回的商品件数';
COMMENT ON COLUMN trade_aftersale_line.restock_quantity IS '商家确认收货验收后可重新入库售卖的完好件数（NULL=尚未人工验收）';

CREATE INDEX idx_trade_aftersale_line_order_line ON trade_aftersale_line (order_line_id);

-- 历史存量退货退款单平滑回填（保证旧单详情读取与在途单回补无缝兼容）
INSERT INTO trade_aftersale_line (aftersale_id, order_line_id, offer_id, return_quantity, restock_quantity, created_at, updated_at)
SELECT a.id,
       l.id,
       l.offer_id,
       l.quantity,
       CASE
           WHEN a.received_at IS NOT NULL THEN (CASE WHEN a.restock THEN l.quantity ELSE 0 END)
           ELSE NULL
       END,
       a.created_at,
       a.updated_at
FROM trade_aftersale a
JOIN trade_order_line l ON l.order_id = a.order_id
WHERE a.kind = 'RETURN_REFUND';
