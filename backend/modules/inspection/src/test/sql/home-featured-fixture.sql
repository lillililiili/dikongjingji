-- Used only inside InspectionHomeFeaturedPostgresTest's rolled-back transaction.
CREATE TEMP TABLE home_fixture(n int PRIMARY KEY, id uuid NOT NULL);
INSERT INTO home_fixture SELECT n, gen_random_uuid() FROM generate_series(1, 5) n;
INSERT INTO inspection_service(id, provider_id, title, city_code, status, service_no, category_code,
    category_name, summary, price_mode, currency, availability, primary_action, created_at)
SELECT id, gen_random_uuid(), 'fixture ' || n, '990201', 'ACTIVE', 'fixture-' || id, 'PARK',
    '园区', 'feature selection', 'PROJECT_QUOTE', 'CNY', 'AVAILABLE', 'REQUEST_QUOTE',
    date '2001-01-01' + n FROM home_fixture;
INSERT INTO inspection_service_city(service_id, city_code)
SELECT id, code FROM home_fixture CROSS JOIN (VALUES ('990201'), ('990202')) c(code);
INSERT INTO inspection_service_booking_item(service_id, item_code, item_label)
SELECT id, 'BASIC', '巡检' FROM home_fixture;

CREATE FUNCTION pg_temp.home_change(nr int, kind text, summary_text text, at_date date)
RETURNS void LANGUAGE sql AS $$
    INSERT INTO inspection_catalog_change(subject_type, subject_id, action, summary, operator_id, operator_name, changed_at)
    SELECT 'SERVICE', id, kind, summary_text, (SELECT id FROM identity_user ORDER BY id LIMIT 1), 'test', at_date
    FROM home_fixture WHERE n = nr
$$;

CREATE FUNCTION pg_temp.home_complete(nr int, city text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    fixture inspection_service;
    buyer uuid := gen_random_uuid();
    prefix text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
    reservation uuid; plan uuid; service_order uuid; visit uuid; delivery uuid;
BEGIN
    SELECT s.* INTO STRICT fixture FROM inspection_service s JOIN home_fixture f USING(id) WHERE f.n = nr;
    INSERT INTO inspection_reservation(reservation_no, customer_id, provider_id, service_id, service_title_snapshot,
        city_code, address_ciphertext, preferred_service_date, preferred_time_slot_code, contact_name_ciphertext,
        contact_mobile_ciphertext, agreement_version, created_by, updated_by)
    VALUES (prefix, buyer, fixture.provider_id, fixture.id, fixture.title, city, 'test', current_date, 'MORNING',
        'test', 'test', 'test', buyer, buyer) RETURNING id INTO reservation;
    INSERT INTO inspection_service_plan(plan_no, reservation_id, provider_id, plan_version, status, service_date,
        valid_until, total_amount_minor, created_by, updated_by)
    VALUES (prefix, reservation, fixture.provider_id, 1, 'CONFIRMED', current_date, now(), 0, buyer, buyer)
    RETURNING id INTO plan;
    INSERT INTO inspection_plan_visit(plan_id, visit_no, planned_date) VALUES (plan, 1, current_date);
    INSERT INTO inspection_service_order(service_order_no, reservation_id, plan_id, customer_id, provider_id, status,
        service_snapshot, created_by, updated_by)
    VALUES (prefix, reservation, plan, buyer, fixture.provider_id, 'ACCEPTED', '{}', buyer, buyer)
    RETURNING id INTO service_order;
    INSERT INTO inspection_service_visit(service_order_id, visit_no, planned_date, status, created_by, updated_by)
    VALUES (service_order, 1, current_date, 'ACCEPTED', buyer, buyer) RETURNING id INTO visit;
    INSERT INTO inspection_delivery(service_order_id, visit_id, status, issue_count, published_by)
    VALUES (service_order, visit, 'ACCEPTED', 0, fixture.provider_id) RETURNING id INTO delivery;
    INSERT INTO inspection_acceptance(service_order_id, visit_id, delivery_id, accepted_by, idempotency_key)
    VALUES (service_order, visit, delivery, buyer, gen_random_uuid());
END $$;
