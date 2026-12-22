-- D-47: a house moved from another instance keeps its change log, but the people who
-- made the changes have no account here. Their name stays with the entry.
ALTER TABLE change_logs ADD COLUMN author_name text;
