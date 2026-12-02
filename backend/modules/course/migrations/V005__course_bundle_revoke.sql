-- 2026-12-02（课程 V005，docs/delivery/问题关闭记录.md R-19）：买硬件附赠的录播课，商品订单全额退款后收回学习权益。
-- 开通记录加状态 REVOKED（页面上显示为已关闭，不能再看付费章节），事件加 BUNDLE_REVOKED。
ALTER TABLE course_enrollment DROP CONSTRAINT course_enrollment_status_check;
ALTER TABLE course_enrollment ADD CONSTRAINT course_enrollment_status_check
    CHECK (status IN ('PENDING_PAYMENT', 'ACTIVE', 'CLOSED', 'REFUNDED', 'EXPIRED', 'REVOKED'));
ALTER TABLE course_enrollment DROP CONSTRAINT course_enrollment_active_is_activated;
ALTER TABLE course_enrollment ADD CONSTRAINT course_enrollment_active_is_activated
    CHECK (status NOT IN ('ACTIVE', 'REFUNDED', 'EXPIRED', 'REVOKED') OR activated_at IS NOT NULL);

ALTER TABLE course_enrollment_event DROP CONSTRAINT course_enrollment_event_event_check;
ALTER TABLE course_enrollment_event ADD CONSTRAINT course_enrollment_event_event_check
    CHECK (event IN (
        'ORDERED', 'PAYMENT_CONFIRMED', 'PAYMENT_RESTORED', 'PAYMENT_CLOSED', 'BUNDLED', 'STARTED',
        'REFUND_REQUESTED', 'BUNDLE_REVOKED'
    ));
