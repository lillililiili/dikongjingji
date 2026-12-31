-- Only fulfilled mall orders paid via mini-program JSAPI. No payer identity or token stored.
CREATE TABLE trade_wechat_shipping (
    order_id uuid PRIMARY KEY REFERENCES trade_order(id),
    payment_id uuid NOT NULL UNIQUE REFERENCES trade_payment(id),
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz DEFAULT now(),
    result varchar(48) NOT NULL DEFAULT 'PENDING',
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_wechat_shipping_due ON trade_wechat_shipping(next_attempt_at)
    WHERE next_attempt_at IS NOT NULL;
