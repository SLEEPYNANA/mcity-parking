# mCITY Car Park — code review handover

Start with [Reviewer guide](docs/REVIEW_GUIDE.md), [Architecture](docs/ARCHITECTURE.md) and [Verification results](docs/VERIFICATION.md). The root is the standalone candidate; [reference/live-site](reference/live-site) contains the sanitized live implementation. Neither contains the live resident database.

Prepared from the working private Sites version. This is a separate deployment package: it does not change the current site. The standalone application uses its own email/password accounts, not ChatGPT sign-in.

## Included

- The existing parking cards, map, register, yellow/blue status rules, ownership/rental fields, register archives and daily incident workflow.
- Standalone Node 24 server and SQLite database. No npm dependencies are needed.
- Invite-only accounts: **viewer** can read; **staff** and **admin** can save register/case changes. The backend enforces read-only roles; hiding buttons is not the security boundary.
- Password hashing using scrypt, opaque hashed sessions, HttpOnly/SameSite cookies (Secure in production), same-origin write checks, sign-in attempt limits, logout, password change and session revocation.
- Local-only browser setup; command-line account creation/reset/disable. Hosted admin accounts are created from an authorised shell. There is no public signup or automated reset-email service in this edition.
- A Dockerfile, Fly.io configuration (`fly.toml`), Render blueprint, GitHub test and security workflows.
- Scheduled encrypted backups inside the app, clean shutdown, and a go-live checklist (`node scripts/preflight.mjs`).

This is a tested migration candidate, not a completed hosting deployment or an independent security audit. Keep the current site running until the replacement is deployed, data is transferred and management has tested it.

## Data stays separate from code

Resident names, regos, contacts, existing incidents and archive data are NOT included in this source package. The register starts blank with all 557 spot identifiers and plan locations. Source files are not a live database backup. Do not put resident exports, SQLite files, passwords or setup keys in GitHub.

The supplied floor-plan drawing remains building-specific. Use a **private repository**.

## Local test

1. Install Node 24 or later.
2. Run `npm ci`, then `npm run build` and `npm test`.
3. Set `APP_ORIGIN=http://localhost:3000`, `DATABASE_PATH=./storage/mcity.sqlite` and a random `AUTH_SETUP_TOKEN` of at least 32 characters in your local environment.
4. Run `npm start`. Visit `/setup` to create the first administrator, then `/login` for ordinary sign-in.

Never reuse test credentials for real accounts. The local development setup key is entered on the local setup form and is never placed in a URL.

## Hosting on Fly.io (lowest cost)

Follow [docs/DEPLOY_FLY.md](docs/DEPLOY_FLY.md). In short: set your app name in `fly.toml`, `fly apps create`, `fly secrets set BACKUP_KEY=…`, then `fly deploy --ha=false`. Create the first administrator in `fly ssh console`, approve their passkey, and run `node scripts/preflight.mjs` until it reports no failures.

## Hosting on Render

Render's free plan has no persistent disk, so the database would be wiped on every restart. Use a paid instance with the disk in `render.yaml`. You must also choose a proxy mode (see `.env.example`) after confirming which client-address header Render guarantees. This guide has not verified one for Render.

1. Create an empty **private** GitHub repository named `mcity-parking`. Upload these source files; do not upload database exports.
2. Connect that repository to Render and deploy the included `render.yaml` blueprint. It declares a paid service and persistent disk: review the hosting charge before provisioning. No service or charge has been created by this package.
3. Set `APP_ORIGIN` to the exact HTTPS URL assigned by the host, without a trailing slash. The database must be on the disk at `/app/storage/mcity.sqlite`.
4. From an authorised hosting shell, create the first administrator with `node scripts/user.mjs add ADMIN_EMAIL admin`, supplying the password over private stdin as described below. Use the deployed `DATABASE_PATH`. Sign in at `/login` and complete passkey approval. Browser setup is disabled in production; remove any old `AUTH_SETUP_TOKEN` from the host after updating. Never paste passwords into chat or GitHub.
5. Import the live data **before opening the main workspace** if using the full transfer procedure below. A regular visit to `/` seeds a blank register.
6. Check owner/staff/viewer access, a real record save, its archive, temporary parking conflicts, daily follow-ups and a backup restore before replacing the old URL.
7. Attach a domain only when you are ready. Keep the service single-instance with this SQLite design; horizontal scaling needs a database architecture change.

Render disk-backed services can briefly interrupt during deployment. Maintain consistent database backups separate from the host; disk snapshots alone are not a database recovery plan.

Official hosting references:
- https://render.com/docs/blueprint-spec
- https://render.com/docs/docker
- https://render.com/docs/disks

## Staff and administrator passkeys

Every staff and administrator sign-in requires the account password and a personal passkey verified with a PIN or biometrics. Use HTTPS or localhost. Existing password-only sessions for these roles lose access on rollout. Arrange operator availability before the next shift.

1. Sign in with your password and create your passkey when prompted. On shared concierge computers, use a personal phone or individual security key. Keep your request ID on screen.
2. An authorised operator verifies your identity and matches the ID directly with the request on your device. Within ten minutes the operator runs `node scripts/approve-passkey.mjs EMAIL REQUEST_ID` in a trusted server terminal using the same DATABASE_PATH and APP_ORIGIN as the app.
3. Sign in again and verify the passkey. Viewers continue to use password sign-in.
4. For a lost key, the operator verifies identity first, then runs `node scripts/revoke-passkeys.mjs EMAIL`. This revokes keys, pending requests, the password and sessions. Use the existing password reset command below, then repeat enrolment and approval.

## Accounts

Account administration currently uses the hosting shell; a user-management screen can be added later.

- `node scripts/user.mjs list`
- `node scripts/user.mjs add someone@example.com viewer` (or `staff`/`admin`), supplying `{ "password": "..." }` through private stdin.
- `node scripts/user.mjs reset someone@example.com`, supplying the new password through private stdin. Existing sessions are revoked.
- `node scripts/user.mjs disable someone@example.com`. The last administrator cannot be disabled.

Don't put passwords in command arguments or Git. Users can change their own password at `/account`. New public self-registration is intentionally unavailable. Giving a website account never grants GitHub/developer access.

## Transfer the existing live data

The current site remains the authoritative source until cutover. No live data has been moved yet.

- **Current register only:** export its JSON backup from the old site and use Import backup after signing in to the new site as staff/admin. This route does not transfer old archives or incidents.
- **Full migration:** export the five application tables from the old site's database viewer: `parking_registry`, `parking_archive`, `parking_audit`, `parking_cases`, `parking_case_events`. Create a private JSON bundle of the form `{ "tables": { "parking_registry": [rows], "parking_archive": [rows], ... } }`. Each row must retain its original column values; JSON `data` columns remain JSON strings.
- On a fresh target database, run `node scripts/import-transfer.mjs /private/path/full-transfer.json` using the hosting shell. It inserts all five tables in one transaction and refuses to overwrite existing application records. User accounts are deliberately separate.
- Compare source/target row counts and spot/case/archive contents, then test reads and saves. Pause edits during the final export/cutover to avoid losing updates made after the export. Keep the old site available until acceptance.

Large register/archive rows exceed the connected database row viewer's safe response limit; a complete export is needed rather than copying a truncated display. This package does not pretend that a seed file is the live data.

## Backup and recovery

When `BACKUP_DIR` and `BACKUP_KEY` are set, the running app makes an encrypted backup 5 minutes after start and every `BACKUP_INTERVAL_HOURS` (default 24), keeping `BACKUP_RETENTION_DAYS` (default 30). These stay on the same disk as the database. You still need to copy them off the host regularly (see docs/DEPLOY_FLY.md).

Use the [encrypted backup and recovery runbook](docs/ENCRYPTED_RECOVERY.md) for the new backup and restore commands, secret handling, and a synthetic restore rehearsal. The code schedules local encrypted backups; it does not configure off-host storage or alerts.

## Ownership and changes

Connect IT owns deployment, hosting, security sign-off and future changes from handover (December 2026). Changes go through pull requests on this repository and must pass the automated tests and security checks before merging. Deploy only reviewed commits from `main`.

Staff and residents only see the parking website and their own account. They never get access to the code, the host or the database.

Before production, complete the checklist in [docs/STAGING_ACCEPTANCE.md](docs/STAGING_ACCEPTANCE.md). In particular: off-host backup copies with a timed restore drill, alerting for backup failures, a management decision on viewer fields, and an independent security review. This package doesn't claim those are already in place.
