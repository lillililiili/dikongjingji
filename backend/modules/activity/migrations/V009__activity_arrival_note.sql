-- Navigation coordinates already live in activity.venue_location (WGS84).
ALTER TABLE activity ADD COLUMN arrival_note varchar(240);
