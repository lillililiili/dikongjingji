-- Only grant the development fixtures their actual business identities. Never override a review.
INSERT INTO identity_business_identity (organization_id,kind,status,last_action)
SELECT o.id, seed.kind, 'ACTIVE','MIGRATE'
FROM (
SELECT id, 'SERVICE_PROVIDER' FROM identity_organization WHERE organization_code = 'DEV-PROVIDER-YUNYI'
UNION SELECT id, 'ACTIVITY_ORGANIZER' FROM identity_organization WHERE organization_code = 'DEV-ACT-VENUE'
UNION SELECT id, 'VENUE_OPERATOR' FROM identity_organization WHERE organization_code = 'DEV-ACT-VENUE'
) AS seed(id,kind) JOIN identity_organization o ON o.id = seed.id
WHERE o.organization_type = 'PROVIDER' AND o.organization_code LIKE 'DEV-%'
ON CONFLICT DO NOTHING;
