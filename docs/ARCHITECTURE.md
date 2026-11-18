# Architecture and code map

## Two implementations

The repository root is a standalone migration candidate, not the currently hosted application. `reference/live-site/` is a sanitized source snapshot of the ChatGPT-hosted version. Do not deploy the reference directory as the standalone server or replace root worker code with its owner-email authorization rule.

```mermaid
flowchart TD
  A[Browser] --> B[Node HTTP server]
  B --> C[Email/password sessions]
  C --> D[Role and origin checks]
  D --> E[Shared parking Worker handler]
  E --> F[SQLite adapter]
  F --> G[(SQLite database)]
```

The standalone server gates both assets and APIs, strips incoming platform identity headers, injects authenticated account identity, and blocks viewer writes. It delegates parking operations to the built Worker handler. `scripts/build.mjs` embeds public assets, plan geometry and a blank register seed in `dist/server/index.js`. The generated build is intentionally omitted from Git; rebuild before starting.

```mermaid
flowchart TD
  A[Live-site browser] --> B[ChatGPT Sites authentication]
  B --> C[Site email allowlist]
  C --> D[Cloudflare Worker]
  D --> E[Owner write authorization]
  E --> F[(D1 database)]
```

Sites dispatch supplies trusted identity headers in the live environment. A raw local Worker is not a standalone authentication boundary. The reference owner email is `owner@example.test`; the published site's owner configuration was redacted. Viewers can read resident/contact data and history. No field-level privacy roles exist.

## Modules

| Path | Responsibility |
| --- | --- |
| public/index.html, app.js | Cards, map, register, editing, filters, exports |
| public/cases.js | Incident UI, daily follow-up date default, temporary allocations |
| public/plan-data.js, assets/residential-plan.svg | Supplied plan geometry and vector artwork |
| worker/index.js | Validation, optimistic revisions, registry and incident persistence |
| scripts/build.mjs | Generate embedded Worker module |
| server.mjs | Standalone HTTP, identity boundary, authorization, origin checks |
| auth.mjs | scrypt hashes, session token hashing, rate limits |
| db.mjs | SQLite migrations and D1-compatible adapter |
| drizzle/ | Application tables and immutable history triggers |
| scripts/user.mjs | Standalone account administration |
| scripts/import-transfer.mjs | Full application-table transfer into an empty target |
| scripts/backup.mjs | Consistent SQLite backup |
| reference/live-site/ | Sanitized current live implementation and its tests |

## Persistence

| Table | Data |
| --- | --- |
| parking_registry | One B2 row: full JSON spot register, revision, timestamp |
| parking_archive | Prior JSON register snapshots; update/delete triggers reject changes |
| parking_audit | Save actions, actors, revision, counts, timestamp |
| parking_cases | Incident JSON plus indexed active/affected/temporary spot fields |
| parking_case_events | Append-only incident versions with actor/timestamp |
| auth_users | Standalone account, password hash, role, active flag |
| auth_sessions | Hashed opaque token, user ID, expiry |
| auth_attempts | Standalone persistent rate-limit counters |
| standalone_migrations | Applied application migration tags |

The five parking tables are shared concepts; auth tables exist only in standalone. Whole-register snapshots are simple but archives grow with every save. A future per-spot relational model requires an explicit migration.

## Save transaction

A register PUT validates identifiers, size and coordinates, archives the previous revision, updates only the matching revision, then appends an audit record in one database batch transaction. A stale revision returns 409; clients must reload/reconcile. Incident saves similarly require the expected revision and retain case events. Archives are editing history, not off-host disaster recovery.

Temporary assignments are incident fields and do not replace ownership. Closing after resident return releases the temporary allocation. Recheck scheduling is a UI date default, not an automated patrol, email or SMS notification service.

## HTTP API

| Method/path | Function |
| --- | --- |
| GET/PUT /api/registry | Read/save full register |
| GET /api/archives | Paginated prior snapshots |
| GET /api/archives/{revision} | Read a snapshot |
| GET /api/history | Recent register audit events |
| GET /api/cases | List incidents |
| PUT /api/cases/{id} | Create/update incident |
| GET /api/cases/{id}/history | Incident version history |
| GET /api/access | Live-reference owner edit permission |
| GET /api/me | Standalone current account |
| POST /auth/setup | One-time standalone first admin |
| POST /auth/login, /auth/logout | Standalone session lifecycle |
| POST /auth/password | Change own password, revoke old sessions |
| GET /health | Standalone process health only; not a database readiness check |

## Hosting and migration

The root Render configuration describes one paid Docker web service and one persistent disk. It has not been activated by this review. SQLite requires single-instance operation with its data on persistent storage. The discussed Supabase/free-host alternative is not implemented.

Use the root README for setup, role administration, transfer and restore. Do not place live exports or credentials in Git. Seed code does not reproduce the current live database. A real cutover requires complete table export, source/target reconciliation and acceptance testing. A custom domain, reliable off-host backups, monitoring and incident response remain operational work.
