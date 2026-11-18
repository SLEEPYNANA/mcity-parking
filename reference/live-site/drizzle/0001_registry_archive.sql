CREATE TABLE parking_archive (revision INTEGER PRIMARY KEY NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT NOT NULL, archived_by TEXT NOT NULL);
--> statement-breakpoint
CREATE TRIGGER parking_archive_no_update BEFORE UPDATE ON parking_archive BEGIN SELECT RAISE(ABORT, 'Archived records cannot be edited'); END;
--> statement-breakpoint
CREATE TRIGGER parking_archive_no_delete BEFORE DELETE ON parking_archive BEGIN SELECT RAISE(ABORT, 'Archived records cannot be deleted'); END;
