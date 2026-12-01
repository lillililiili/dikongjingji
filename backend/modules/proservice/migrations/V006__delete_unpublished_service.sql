ALTER TABLE pro_service DROP CONSTRAINT pro_service_status_check;
ALTER TABLE pro_service ADD CONSTRAINT pro_service_status_check
    CHECK (status IN ('PUBLISHED', 'UNPUBLISHED', 'DELETED'));

ALTER TABLE pro_service_change DROP CONSTRAINT pro_service_change_action_check;
ALTER TABLE pro_service_change ADD CONSTRAINT pro_service_change_action_check
    CHECK (action IN ('CREATE', 'UPDATE', 'PUBLISH', 'OFFLINE', 'IMPORT', 'DELETE'));
