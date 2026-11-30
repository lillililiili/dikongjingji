ALTER TABLE inspection_service_visit
 ADD COLUMN pilot_id uuid,
 ADD COLUMN pilot_assigned_at timestamptz,
 ADD COLUMN pilot_source varchar(12) CHECK (pilot_source IN ('CLAIM','ASSIGN')),
 ADD COLUMN pilot_schedule_changed boolean NOT NULL DEFAULT false,
 ADD COLUMN pilot_device_name varchar(120),
 ADD CONSTRAINT ck_visit_pilot_assignment CHECK ((pilot_id IS NULL) = (pilot_assigned_at IS NULL)
    AND (pilot_id IS NULL) = (pilot_source IS NULL));
CREATE INDEX idx_visit_pilot ON inspection_service_visit(pilot_id,status,planned_start_at) WHERE pilot_id IS NOT NULL;
CREATE INDEX idx_visit_pilot_hall ON inspection_service_visit(planned_start_at,service_order_id)
 WHERE pilot_id IS NULL AND status = 'SCHEDULED';
CREATE TABLE inspection_pilot_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), visit_id uuid NOT NULL REFERENCES inspection_service_visit(id),
 pilot_id uuid NOT NULL, actor_id uuid NOT NULL,
 action varchar(20) NOT NULL CHECK (action IN ('CLAIM','ASSIGN','RELEASE','RECALL','DISABLE','CONTACT')),
 occurred_at timestamptz NOT NULL DEFAULT now(), request_id varchar(80) NOT NULL
);
CREATE INDEX idx_pilot_history_visit ON inspection_pilot_history(visit_id,occurred_at);
ALTER TABLE inspection_state_transition DROP CONSTRAINT inspection_state_transition_actor_type_check,
 ADD CONSTRAINT inspection_state_transition_actor_type_check
 CHECK (actor_type IN ('CUSTOMER','PROVIDER_OPERATOR','PLATFORM_OPERATOR','PROVIDER_PILOT','SYSTEM'));

-- Both direct schedule edits and approved customer requests use the visit row.
CREATE FUNCTION inspection_pilot_changed_schedule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.pilot_id IS NOT NULL AND NEW.pilot_id = OLD.pilot_id AND
   (NEW.planned_start_at IS DISTINCT FROM OLD.planned_start_at OR NEW.planned_date <> OLD.planned_date) THEN
   NEW.pilot_schedule_changed := true;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pilot_changed_schedule BEFORE UPDATE OF planned_date,planned_start_at ON inspection_service_visit
 FOR EACH ROW EXECUTE FUNCTION inspection_pilot_changed_schedule();
