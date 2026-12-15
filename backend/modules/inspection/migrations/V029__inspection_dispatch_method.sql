-- 目录与需求是两条不同的路径。未标明无人机时，不从标题或方案说明猜测。
CREATE OR REPLACE FUNCTION inspection_catalog_allows_pilot(reservation uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM inspection_reservation r
        JOIN inspection_service_method m ON m.service_id = r.service_id
        WHERE r.id = reservation AND m.method_code = 'UAV'
    )
$$;

CREATE OR REPLACE FUNCTION inspection_snapshot_pilot_eligibility() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.service_snapshot ? 'quotedServiceMethod' THEN
        NEW.pilot_dispatch_eligible := coalesce(
            NEW.service_snapshot->>'quotedServiceMethod' IN ('UAV','UAV_ROBOT'), false);
    ELSE
        NEW.pilot_dispatch_eligible := inspection_catalog_allows_pilot(NEW.reservation_id);
    END IF;
    RETURN NEW;
END $$;

-- 升级前的独立需求单没有结构化方式。保留历史执行人、进度及目录订单快照。
UPDATE inspection_service_order o SET pilot_dispatch_eligible = false
FROM inspection_reservation r
WHERE o.reservation_id = r.id AND r.service_id IS NULL AND o.pilot_dispatch_eligible
  AND o.status IN ('ARRANGING','AWAITING_PAYMENT')
  AND NOT EXISTS (
      SELECT 1 FROM inspection_service_visit v
      WHERE v.service_order_id = o.id
        AND (v.pilot_id IS NOT NULL OR v.status NOT IN ('PENDING_SCHEDULE','SCHEDULED')
             OR EXISTS (SELECT 1 FROM inspection_pilot_history h
                        WHERE h.visit_id = v.id AND h.action IN ('CLAIM','ASSIGN')))
  );
