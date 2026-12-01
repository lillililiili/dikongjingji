-- psql -X -f pilot-dispatch-snapshot.sql in an isolated PostgreSQL test database.
-- The schema and every fixture row roll back together. No existing rows are used.
\set ON_ERROR_STOP on
BEGIN;
SELECT 'pilot_snapshot_' || replace(gen_random_uuid()::text, '-', '') AS fixture_schema \gset
CREATE SCHEMA :"fixture_schema";
SET LOCAL search_path TO :"fixture_schema";
CREATE TABLE inspection_reservation (id uuid PRIMARY KEY, service_id uuid NOT NULL);
CREATE TABLE inspection_service_method (service_id uuid, method_code text);
CREATE TABLE inspection_service_order (id uuid PRIMARY KEY, reservation_id uuid, sample text UNIQUE);
CREATE TABLE inspection_service_visit (id uuid PRIMARY KEY, service_order_id uuid, pilot_id uuid);
CREATE TABLE inspection_pilot_history (visit_id uuid, action text);

INSERT INTO inspection_reservation VALUES (gen_random_uuid(), gen_random_uuid());
INSERT INTO inspection_service_method SELECT service_id, 'ROBOT' FROM inspection_reservation;
INSERT INTO inspection_service_order
SELECT gen_random_uuid(), r.id, sample FROM inspection_reservation r
CROSS JOIN (VALUES ('assigned'), ('released'), ('never dispatched')) cases(sample);
INSERT INTO inspection_service_visit
SELECT gen_random_uuid(), id, CASE WHEN sample = 'assigned' THEN gen_random_uuid() END
FROM inspection_service_order;
INSERT INTO inspection_pilot_history
SELECT v.id, action FROM inspection_service_visit v JOIN inspection_service_order o ON o.id = v.service_order_id
CROSS JOIN (VALUES ('CLAIM'), ('RELEASE')) events(action) WHERE o.sample = 'released';

\ir ../../../migrations/V023__pilot_dispatch_eligibility.sql

DO $test$
DECLARE
    reservation uuid;
    service uuid;
    eligible text[];
BEGIN
    SELECT id, service_id INTO STRICT reservation, service FROM inspection_reservation;
    INSERT INTO inspection_service_order(id, reservation_id, sample)
    VALUES (gen_random_uuid(), reservation, 'new ground');
    INSERT INTO inspection_service_method VALUES (service, 'UAV');
    INSERT INTO inspection_service_order(id, reservation_id, sample)
    VALUES (gen_random_uuid(), reservation, 'new mixed');
    DELETE FROM inspection_service_method WHERE service_id = service AND method_code = 'ROBOT';
    INSERT INTO inspection_service_order(id, reservation_id, sample)
    VALUES (gen_random_uuid(), reservation, 'new UAV');
    DELETE FROM inspection_service_method WHERE service_id = service;
    INSERT INTO inspection_service_order(id, reservation_id, sample)
    VALUES (gen_random_uuid(), reservation, 'legacy untagged');
    INSERT INTO inspection_service_method VALUES (service, 'ROBOT');

    SELECT array_agg(sample ORDER BY sample COLLATE "C") INTO eligible
    FROM inspection_service_order WHERE pilot_dispatch_eligible;
    IF eligible IS DISTINCT FROM ARRAY['assigned','legacy untagged','new UAV','new mixed','released'] THEN
        RAISE EXCEPTION 'Unexpected dispatch eligibility after editing the catalog: %', eligible;
    END IF;
END $test$;
ROLLBACK;
