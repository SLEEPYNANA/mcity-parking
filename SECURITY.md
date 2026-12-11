# Security

This repository is private and holds no resident data. Keep it that way: never commit database files, exports, backups, passwords, `BACKUP_KEY` or setup keys.

## Reporting a problem

Report a suspected vulnerability or data exposure privately to the repository owner. Don't open a public issue. If resident data may have been exposed, tell building management the same day so they can decide on notification.

## What the app enforces

- Invite-only accounts. Viewers are read-only. They see bay position and status, plus an occupancy summary the server calculates from the full record (four true/false values: vehicle recorded, reserved, potentially empty, empty). They never receive names, contacts, regos, vehicle details or notes.
- Live updates (`/api/events`) carry only a change counter. Pages re-read data through the normal role-filtered routes. Streams need a valid session, are capped per user, and close within 25 seconds of logout or session expiry. Staff and administrators need a password plus an approved passkey.
- Scrypt password hashing, hashed opaque sessions in HttpOnly, SameSite=Strict, Secure cookies, and an 8-hour session limit.
- Same-origin checks on every write, strict JSON size and shape limits, and an allowlist of write routes.
- Per-visitor and per-account sign-in limits. Hosted deployments must set exactly one proxy mode (`CLIENT_IP_HEADER`, `TRUSTED_PROXY_IPS` or `TRUST_LOCAL_PROXY`); `scripts/preflight.mjs` checks this.
- CSP with script hashes, frame blocking, HSTS, no-store caching, and a restrictive Permissions-Policy.
- Encrypted (AES-256-GCM) scheduled backups with integrity-checked restore.

## Before production

These are not provided by the code and need an owner: an independent security review, off-host backup custody and a restore drill, log alerting for `backup_failed` and repeated 401/429 events, and a management decision on which fields viewers may see.
