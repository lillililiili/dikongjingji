ALTER TABLE notification_message DROP CONSTRAINT notification_message_category_check,
 ADD CONSTRAINT notification_message_category_check CHECK(category IN ('SERVICE_PROGRESS','DEMAND_QUOTE','CUSTOMER_SERVICE',
   'TRADE_LOGISTICS','ACTIVITY_REMINDER','LIVE_REMINDER','SYSTEM_NOTICE','PILOT_TASK'));
ALTER TABLE notification_message DROP CONSTRAINT notification_message_target_type_check,
 ADD CONSTRAINT notification_message_target_type_check CHECK(target_type IN ('INSPECTION_PLAN','INSPECTION_FULFILLMENT',
   'INSPECTION_DELIVERY','DEMAND','CONVERSATION','TRADE_ORDER','ACTIVITY_ENROLLMENT','ACTIVITY_ORDER','VENUE_BOOKING',
   'LIVE_ROOM','SYSTEM_NOTICE','ACTIVITY_WAITLIST','PILOT_TASK'));
-- Keep the assignment/schedule update and its inbox entry in the same transaction.
CREATE FUNCTION pilot_task_notice(recipient uuid, visit uuid, kind text, message text, revision integer)
RETURNS void LANGUAGE sql AS $$
 INSERT INTO notification_message(recipient_id,category,event_code,title,body,target_type,target_id,source_key,occurred_at)
 VALUES(recipient,'PILOT_TASK',kind,message,message,'PILOT_TASK',visit,
   'pilot:' || visit || ':' || revision || ':' || kind || ':' || recipient,now()) ON CONFLICT(source_key) DO NOTHING;
$$;
CREATE FUNCTION notify_pilot_visit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.pilot_id IS DISTINCT FROM NEW.pilot_id THEN
   IF NEW.pilot_source = 'ASSIGN' THEN
     PERFORM pilot_task_notice(NEW.pilot_id,NEW.id,'ASSIGNED','服务商为你指定了一项巡检任务',NEW.version);
   END IF;
   IF OLD.pilot_id IS NOT NULL AND NEW.updated_by <> OLD.pilot_id THEN
     PERFORM pilot_task_notice(OLD.pilot_id,NEW.id,'RECALLED','服务商已收回一项巡检任务',NEW.version);
   END IF;
 ELSIF NEW.pilot_id IS NOT NULL AND (NEW.planned_start_at IS DISTINCT FROM OLD.planned_start_at
      OR NEW.planned_date <> OLD.planned_date) THEN
   PERFORM pilot_task_notice(NEW.pilot_id,NEW.id,'RESCHEDULED','巡检排期已变更，请核对时间，也可以放弃任务',NEW.version);
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER pilot_visit_notice AFTER UPDATE OF pilot_id,planned_date,planned_start_at ON inspection_service_visit
 FOR EACH ROW EXECUTE FUNCTION notify_pilot_visit_change();
CREATE FUNCTION notify_pilot_order_cancelled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pilot_task_notice(v.pilot_id,v.id,'CANCELLED','巡检订单已取消，无需到场',NEW.version)
 FROM inspection_service_visit v WHERE v.service_order_id=NEW.id AND v.pilot_id IS NOT NULL;
 RETURN NULL;
END $$;
CREATE TRIGGER pilot_cancel_notice AFTER UPDATE OF status ON inspection_service_order
 FOR EACH ROW WHEN (NEW.status='CANCELLED' AND OLD.status <> NEW.status) EXECUTE FUNCTION notify_pilot_order_cancelled();
