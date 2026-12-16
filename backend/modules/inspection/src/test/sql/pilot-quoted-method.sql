-- psql -X -f pilot-quoted-method.sql in an isolated PostgreSQL test database.
-- The schema and every fixture row roll back together. No existing rows are used.
\set ON_ERROR_STOP on
BEGIN;
SELECT 'pilot_snapshot_' || replace(gen_random_uuid()::text, '-', '') AS fixture_schema \gset
CREATE SCHEMA :"fixture_schema";
SET LOCAL search_path TO :"fixture_schema";
CREATE TABLE inspection_reservation (id uuid PRIMARY KEY, service_id uuid);
CREATE TABLE inspection_service_method (service_id uuid, method_code text);
CREATE TABLE inspection_service_order (id uuid PRIMARY KEY, reservation_id uuid, service_snapshot jsonb, sample text UNIQUE, status text DEFAULT 'ARRANGING');
CREATE TABLE inspection_service_visit (id uuid PRIMARY KEY, service_order_id uuid, pilot_id uuid, status text);
CREATE TABLE inspection_pilot_history (visit_id uuid, action text);

\ir ../../../migrations/V023__pilot_dispatch_eligibility.sql
INSERT INTO inspection_reservation VALUES (gen_random_uuid(), NULL);
INSERT INTO inspection_service_order(id,reservation_id,sample)
SELECT gen_random_uuid(),r.id,s FROM inspection_reservation r CROSS JOIN (VALUES('pending'),('claimed'),('released'),('finished')) x(s);
INSERT INTO inspection_service_visit
SELECT gen_random_uuid(),id,CASE WHEN sample='claimed' THEN gen_random_uuid() END,
       CASE WHEN sample='finished' THEN 'ACCEPTED' ELSE 'SCHEDULED' END FROM inspection_service_order;
INSERT INTO inspection_pilot_history
SELECT v.id, 'CLAIM' FROM inspection_service_visit v JOIN inspection_service_order o ON v.service_order_id=o.id WHERE o.sample='released';
\ir ../../../migrations/V029__inspection_dispatch_method.sql
INSERT INTO inspection_service_order(id,reservation_id,sample,service_snapshot)
SELECT gen_random_uuid(),r.id,s,jsonb_build_object('quotedServiceMethod',s,'serviceTitle','无人机')
FROM inspection_reservation r CROSS JOIN (VALUES('ROBOT'),('ROBOT_DOG'),('UAV'),('UAV_ROBOT'),('UNKNOWN')) x(s);
INSERT INTO inspection_reservation SELECT gen_random_uuid(),gen_random_uuid() FROM generate_series(1,4);
WITH catalog AS (
    SELECT service_id, row_number() OVER (ORDER BY service_id) AS n FROM inspection_reservation WHERE service_id IS NOT NULL
)
INSERT INTO inspection_service_method
SELECT c.service_id,x.method FROM catalog c JOIN (VALUES(1,'UAV'),(2,'ROBOT'),(3,'ROBOT'),(3,'UAV')) x(n,method) ON c.n=x.n;
INSERT INTO inspection_service_order(id, reservation_id, sample)
SELECT gen_random_uuid(), id, 'catalog-' || row_number() OVER (ORDER BY service_id)
FROM inspection_reservation WHERE service_id IS NOT NULL;
DO $test$
BEGIN
    IF (SELECT array_agg(sample ORDER BY sample COLLATE "C") FROM inspection_service_order WHERE pilot_dispatch_eligible)
            IS DISTINCT FROM ARRAY['UAV','UAV_ROBOT','catalog-1','catalog-3','claimed','finished','released'] THEN
        RAISE EXCEPTION 'Wrong pilot eligibility for quoted or existing inspections';
    END IF;
END $test$;
ROLLBACK;
