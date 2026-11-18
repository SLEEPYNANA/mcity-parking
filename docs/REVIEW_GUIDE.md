# Reviewer start here

## Scope

Review both the runnable standalone candidate at repository root and the sanitized live-site reference. The private repository contains code and synthetic data, not resident records, accounts, secrets or a full database backup. It does not include ChatGPT Sites platform internals or third-party hosting source.

## Reproduce checks

Use Node 24.22.3 or compatible Node 24. No third-party npm packages are required.

```bash
npm run build
npm test
npm run test:live
```

For interactive standalone setup, follow README.md. Use newly generated local setup credentials. Use synthetic residents and vehicles during review. `reference/live-site` can be built and tested independently; its actual hosting authentication is supplied by Sites and cannot be reproduced by merely setting headers on a public server.

## Review checklist

- [ ] Run both suites; attach command output and commit SHA.
- [ ] Check login, logout, session expiry/revocation, role enforcement, header spoofing and origin checks.
- [ ] Verify owner/staff can save; viewers cannot, including direct HTTP requests.
- [ ] Check concurrent edits from two tabs and revision conflicts.
- [ ] Confirm old records remain in archives; attempt update/delete of immutable tables.
- [ ] Exercise complaint → notice → next-day check → vehicle moved → resident contacted/returned → closed.
- [ ] Check temporary-space conflicts, manual selection, permission warning and release.
- [ ] Check mobile/desktop map zoom, card selection, filtering, sorting and archive navigation.
- [ ] Check 1C–545C and 217B–228B, including unpositioned bays and duplicate source-row handling.
- [ ] Inspect the difference between recorded occupancy and physically observed availability.
- [ ] Test a synthetic full-data import, rejection on non-empty database, and backup restore in isolation.
- [ ] Verify HTTPS cookie flags, exact APP_ORIGIN, persistent disk permissions and restart persistence on staging.
- [ ] Inspect XSS/data rendering, validation limits, malformed input, account lockout behavior and error logging.
- [ ] Record load/performance results with growing archives; inspect production observability and recovery.

## Known limitations / questions to investigate

1. Standalone deployment and end-to-end migration have not occurred. Hosted OAuth acceptance, HTTPS proxy behavior, restart survival, mobile/browser behavior and load tests require staging verification.
2. No independent security audit, penetration test or commercial acceptance sign-off has been completed.
3. Accounts are administered through a shell; no invitation/password-reset email flow or MFA flow is implemented.
4. Backup creation is manual; automated encrypted off-host backup scheduling and a documented recovery drill are not operating.
5. JSON register snapshots may grow substantially; import checks enforce basic structure but are not a comprehensive semantic validation of all transferred records.
6. Global login limits can deny legitimate users during abuse. Review per-account throttling, proxy-aware IP controls and monitoring before public rollout.
7. Temporary allocation conflict logic deserves adversarial review, especially when a previously temporary bay is later reported as an affected bay in another incident.
8. An apartment with no vehicle record is only potentially empty. Unknown occupancy, ownership and permission must be checked operationally.
9. Live UI permission toggling and local browser drafts need cross-account/browser testing; backend write protection is the authoritative control.
10. The live owner email is hardcoded in that implementation. In this reference it is replaced with owner@example.test. Generalized role administration is in the separate standalone server.
11. Existing audit/history tables do not create an off-site backup. Database administrators can alter triggers; append-only is an application/database rule, not cryptographic tamper evidence.

Report each finding with severity, affected version/file, reproduction steps, expected/actual behavior and recommended fix. Do not test destructively against the live register.
