# Encrypted backup and recovery

These commands are for the standalone M-City app. This branch includes tools and synthetic tests only. The app can schedule local backups (see README); it does not provide a remote destination, retention lock, key vault, or alerting. The existing hosted site is not changed.

## Take an encrypted snapshot

Use Node.js 24, the database's actual absolute path, and an existing private destination directory (mode 0700). Inject BACKUP_KEY as 32 cryptographically random bytes in hex (64 hex characters) via a secret store; never send the key in chat, hardcode it, commit it, or put it next to backups. Keep a recoverable copy in a separate vault and retain old keys for any retained backups encrypted with them. Keep key access scoped and audited.

    node scripts/backup.mjs backup /private/db/mcity.sqlite /private/backup/mcity-YYYY-MM-DD.enc

The tool reads SQLite without opening the app, takes a consistent SQLite snapshot, then encrypts it with AES-256-GCM and a fresh random IV. The destination must not exist; the completed encrypted file is published atomically, mode 0600. Encryption protects copies, not the running database. SQLite produces a temporary plaintext snapshot before encryption; set TMPDIR to a private directory on an encrypted volume and restrict operator access to it. A normal exit removes temporary files. Following a crash, an authorized operator should verify no job is active and securely clean up any abandoned private staging directories.

The optional runner below defaults to 30 days of local retention and requires absolute DATABASE_PATH and BACKUP_DIR values. It only prunes matching old local automated backup files after a new local backup succeeds; it neither sends nor verifies an off-host copy. The app runs it on a schedule when BACKUP_DIR and BACKUP_KEY are set (see README). Set up off-host copies and alerting and pass a restore test before relying on it; do not rely on local retention alone for recovery.

    node scripts/backup-daily.mjs

The built-in schedule runs inside the app, so it can reach the SQLite volume (a separate Render cron job could not). Alert an assigned operator on backup command failure, missing successful remote copies, or failed restores. Keep a separately controlled encrypted copy off-host with protected retention and tightly scoped upload and restore access. Upload and verify the new copy before relying on remote retention; never allow the app service account to delete protected copies. Agree allowed maximum data loss and recovery time with IT.

## Restore and prove recovery

Download a protected external copy into an isolated environment; retrieve the matching key independently. Neither step should affect the current service. Use an empty private destination directory and never point this command at a live database:

    node scripts/backup.mjs restore /private/inbox/backup.enc /private/rehearsal/mcity.sqlite

The tool rejects wrong keys or tampered ciphertext, runs SQLite integrity and foreign-key checks, and will not overwrite existing files or SQLite sidecars. It keeps user accounts and approved passkeys but invalidates restored sessions and clears pending passkey state. If the test hostname differs from the original, passkeys scoped to the original hostname may need an approved test enrollment; do not modify production passkeys to rehearse.

For the first rehearsal, use only generated test data. Record how long it takes. Reconcile row counts **and row IDs/revisions** for the register, archive, audit, cases, and case events. Check a historical archive and a closed incident with both its initial event and closure, and verify that a new edit creates an archive. Confirm a previously issued session no longer works. Keep the old site running until IT and building management verify a protected restore, accept the data, and have an agreed rollback plan.

Local code checks: run npm test or directly run node tests/backup.mjs and node tests/backup-daily.mjs. A passing synthetic test does not establish production backup coverage or operational readiness.
