# Verification record — 19 November 2026

## Provenance

- Standalone baseline: GitHub main commit `100cd6aeb64ed0b8bf2cd6cd74fcc0d872260fbf`.
- Sanitized live reference: Sites source commit `8ffd2d9484283e378961e351fb2157b647cf3af2`.
- Review additions: documentation, synthetic live-source reference, updated owner-aware reference tests, viewer-write checks, standalone record/incident integration tests and CI coverage for both implementations.
- Runtime for this check: Node v24.22.3, Linux.

## Checks actually executed

| Command | Result | Scope |
| --- | --- | --- |
| npm run build | PASS | Standalone Worker/assets generation |
| npm test | PASS | Admin bootstrap, login, identity spoof rejection, private assets, viewer writes, origin checks, password/session revocation, logout, rate limits, staff saves, stale revisions, archives, incident conflicts/history/release |
| npm run test:live | PASS | Sanitized live build, 557 IDs, schema, registry validation/save, audit, immutable archives, B-series integration, incident conflicts/history, manual temporary spot and viewer write denial |

All test records are synthetic and use temporary/in-memory databases. No production records were written. npm emitted a host configuration warning about http-proxy; test commands exited successfully.

The suites do not prove every UI path, production security or operational readiness. Docker is unavailable in the review environment, so no container build was performed. No live Render deployment or production migration was performed. Browser/mobile, load, full backup recovery, email delivery and platform sign-in as an external reviewer are not certified by these tests. See REVIEW_GUIDE.md for the remaining acceptance work.

GitHub Actions runs the two suites on future pushes/PRs; inspect the Actions result for the exact review commit rather than treating this report as a substitute for CI.

## Deployment-readiness update — 10 December 2026

Branch `claude/deploy-readiness`, built on the combined staging candidate (#9). Node v24.24.0, Linux.

| Check | Result |
| --- | --- |
| npm run build, npm test (auth, records, backup, backup-daily, deploy) | PASS |
| npm run test:live | PASS |
| Production-mode start as a non-root user, root-owned app files, writable storage | PASS (`/health` 200, `/setup` 404, clean SIGTERM shutdown) |
| Scheduled backup job and preflight against a production-style configuration | PASS (encrypted backup written; preflight correctly fails until an admin passkey is approved) |
| Memory with six simultaneous sign-ins and map loads | Peak about 290 MB RSS, so the Fly configuration uses 512 MB |

Not run here: a Docker build (the review environment could not reach Docker Hub). The new `container` job in `test.yml` builds and starts the image on GitHub Actions, so check that result on the PR. No Fly.io or Render deployment, real data or real passkey device was used.

## Viewer occupancy and live updates — 11 December 2026

| Check | Result |
| --- | --- |
| Shared occupancy rules (`public/occupancy.js`) against the previous in-page functions, 200,000 random records | Identical results |
| `npm test` (now including `tests/live.mjs`), `npm run test:live` | PASS |
| Browser (Chrome), viewer, **before** this fix | Occupied bay 1C shown as empty; 537 of 557 bays empty |
| Browser (Chrome), viewer, after this fix | 1C occupied, 2C "potentially empty", 5C empty; no resident or rego text in the page |
| Staff save seen on an open viewer page without reload | 0.2 s; temporary-parking case 0.4 s |
| Staff page idle / staff page with an open edit when another device saves | Updates in 0.25 s / edit kept, with a "will load when you finish this edit" status |
| Event stream held open past the 30 s request timeout | Open after 62 s, with heartbeats |
