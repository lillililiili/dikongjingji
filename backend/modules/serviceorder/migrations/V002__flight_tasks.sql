-- Flight work is a child of a paid service order. A task never starts or delivers the parent.
CREATE TABLE service_order_flight_task (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES service_order(id),
    title varchar(80) NOT NULL CHECK (btrim(title) <> ''),
    planned_start_at timestamptz NOT NULL,
    status varchar(16) NOT NULL CHECK (status IN ('AVAILABLE','ASSIGNED','IN_PROGRESS','COMPLETED','CANCELLED')),
    pilot_id uuid REFERENCES identity_user(id),
    device_name varchar(120),
    version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    CHECK ((status = 'AVAILABLE' AND pilot_id IS NULL)
        OR (status IN ('ASSIGNED','IN_PROGRESS','COMPLETED') AND pilot_id IS NOT NULL)
        OR status = 'CANCELLED')
);
CREATE INDEX idx_flight_task_order ON service_order_flight_task(order_id,planned_start_at,id);
CREATE INDEX idx_flight_task_hall ON service_order_flight_task(planned_start_at,id) WHERE status='AVAILABLE';
CREATE INDEX idx_flight_task_pilot ON service_order_flight_task(pilot_id,planned_start_at,id) WHERE pilot_id IS NOT NULL;

CREATE TABLE service_order_flight_event (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES service_order_flight_task(id),
    actor_id uuid NOT NULL REFERENCES identity_user(id),
    pilot_id uuid REFERENCES identity_user(id),
    event_code varchar(32) NOT NULL,
    message varchar(500) NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_flight_event_task ON service_order_flight_event(task_id,id);

-- Notify the affected pilot, even when their access to the task has just been revoked.
CREATE FUNCTION notify_service_order_flight_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE notice text;
BEGIN
    notice := CASE NEW.event_code
        WHEN 'ASSIGNED' THEN '服务商为你指定了一项飞行作业'
        WHEN 'RECALLED' THEN '服务商已收回一项飞行作业'
        WHEN 'CANCELLED' THEN '飞行作业已撤销，无需到场'
        END;
    IF notice IS NOT NULL AND NEW.pilot_id IS NOT NULL THEN
        INSERT INTO notification_message(recipient_id,category,event_code,title,body,target_type,target_id,source_key,occurred_at)
        VALUES(NEW.pilot_id,'PILOT_TASK','PRO_SERVICE_' || NEW.event_code,notice,notice,'PILOT_TASK',
               NEW.task_id,'service-flight-event:' || NEW.id,NEW.occurred_at);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER flight_event_notice AFTER INSERT ON service_order_flight_event
    FOR EACH ROW EXECUTE FUNCTION notify_service_order_flight_event();
