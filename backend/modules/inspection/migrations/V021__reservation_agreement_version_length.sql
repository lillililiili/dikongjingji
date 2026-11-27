-- Published platform agreement versions can contain up to 40 characters.
ALTER TABLE inspection_reservation ALTER COLUMN agreement_version TYPE varchar(40);
