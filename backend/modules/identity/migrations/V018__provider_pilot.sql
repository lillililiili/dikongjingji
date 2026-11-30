INSERT INTO identity_role(role_code,role_name,scope_type) VALUES ('PROVIDER_PILOT','巡检飞手','ORGANIZATION');
INSERT INTO identity_permission(permission_code,permission_name) VALUES
 ('inspection.pilot.manage','管理本机构飞手和任务分配'),
 ('inspection.pilot.work','领取本机构任务和更新本人现场记录');
INSERT INTO identity_role_permission(role_id,permission_id)
SELECT r.id,p.id FROM identity_role r JOIN identity_permission p ON
 (r.role_code='PROVIDER_PILOT' AND p.permission_code='inspection.pilot.work') OR
 (r.role_code='PROVIDER_OPERATOR' AND p.permission_code='inspection.pilot.manage');

CREATE TABLE identity_provider_pilot (
 user_id uuid PRIMARY KEY REFERENCES identity_user(id),
 organization_id uuid NOT NULL REFERENCES identity_organization(id),
 license_type varchar(80), license_number_ciphertext text, license_valid_until date,
 version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
 CHECK ((license_type IS NULL) = (license_number_ciphertext IS NULL)
    AND (license_type IS NULL) = (license_valid_until IS NULL))
);
CREATE INDEX idx_provider_pilot_roster ON identity_provider_pilot(organization_id,user_id);
CREATE TABLE identity_pilot_command (
 actor_id uuid NOT NULL REFERENCES identity_user(id), command_key uuid NOT NULL,
 command_hash char(64) NOT NULL, resource_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_id, command_key)
);
