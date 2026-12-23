-- Only grant the development fixtures their actual business identities. Never override a review.
INSERT INTO identity_business_identity (organization_id,kind,status,last_action)
SELECT o.id, seed.kind, 'ACTIVE','MIGRATE'
FROM (
SELECT DISTINCT organization_id, 'MERCHANT' FROM course
) AS seed(id,kind) JOIN identity_organization o ON o.id = seed.id
WHERE o.organization_type = 'PROVIDER' AND o.organization_code LIKE 'DEV-%'
ON CONFLICT DO NOTHING;
