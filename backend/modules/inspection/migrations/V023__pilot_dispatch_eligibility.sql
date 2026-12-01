-- Dispatch follows the service the customer confirmed. Later catalog edits apply to new orders.
ALTER TABLE inspection_service_order ADD COLUMN pilot_dispatch_eligible boolean;

CREATE FUNCTION inspection_catalog_allows_pilot(reservation uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT COALESCE(bool_or(m.method_code = 'UAV') OR NOT bool_or(m.method_code = 'ROBOT'), true)
    FROM inspection_reservation r
    JOIN inspection_service_method m ON m.service_id = r.service_id
    WHERE r.id = reservation
$$;

-- Legacy orders have no catalog snapshot. Actual assignments, including completed and released
-- assignments, establish prior flight work. For other orders use the last known catalog methods.
UPDATE inspection_service_order o
SET pilot_dispatch_eligible = inspection_catalog_allows_pilot(o.reservation_id) OR EXISTS (
    SELECT 1 FROM inspection_service_visit v
    WHERE v.service_order_id = o.id AND (
        v.pilot_id IS NOT NULL OR EXISTS (
            SELECT 1 FROM inspection_pilot_history h
            WHERE h.visit_id = v.id AND h.action IN ('CLAIM', 'ASSIGN')
        )
    )
);
ALTER TABLE inspection_service_order ALTER COLUMN pilot_dispatch_eligible SET NOT NULL;

CREATE FUNCTION inspection_snapshot_pilot_eligibility() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.pilot_dispatch_eligible := inspection_catalog_allows_pilot(NEW.reservation_id);
    RETURN NEW;
END $$;

CREATE TRIGGER inspection_snapshot_pilot_eligibility BEFORE INSERT ON inspection_service_order
FOR EACH ROW EXECUTE FUNCTION inspection_snapshot_pilot_eligibility();
