CREATE TABLE parking_cases (id TEXT PRIMARY KEY NOT NULL, affected_spot TEXT NOT NULL, temporary_spot TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE parking_case_events (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, case_id TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX parking_cases_allocations ON parking_cases(active, temporary_spot);
--> statement-breakpoint
CREATE TRIGGER parking_case_events_no_update BEFORE UPDATE ON parking_case_events BEGIN SELECT RAISE(ABORT,'Case history cannot be edited'); END;
--> statement-breakpoint
CREATE TRIGGER parking_case_events_no_delete BEFORE DELETE ON parking_case_events BEGIN SELECT RAISE(ABORT,'Case history cannot be deleted'); END;
