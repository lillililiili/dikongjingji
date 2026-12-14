ALTER TABLE pro_service
    ADD COLUMN primary_action varchar(16) NOT NULL DEFAULT 'REQUEST_QUOTE'
    CHECK (primary_action IN ('RESERVE', 'REQUEST_QUOTE', 'CONSULT', 'NONE'));
