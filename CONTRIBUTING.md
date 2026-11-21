# Contributing to mCITY Car Park

This is a private, building-specific parking management application. The original developer may continue contributing improvements after the operational handover, subject to a written agreement with building management and Connect IT. This document proposes a workflow; it does not grant permissions or supersede employment, contract, intellectual-property or data-protection obligations.

## Responsibilities
- **Building management / product owner:** owns requirements, parking record accuracy, user authorisation and business acceptance.
- **Connect IT / operational maintainer:** owns production hosting, security, backups, incident response and technical release approval, once contracted and appointed.
- **Original developer and other approved contributors:** may design, implement and test improvements on feature branches; they do not receive live-data or production-secret access by default.

All people use individual GitHub identities; management approves repository membership and revokes access when required.

## Branch and review workflow
1. Create a ticket with the business need, expected behaviour, risk and acceptance criteria.
2. Branch from the agreed current integration branch using `feature/<short-name>`, `fix/<short-name>` or `docs/<short-name>`. Initially, use `main` as the base until Connect IT explicitly establishes a `develop` branch.
3. Work locally with dummy/synthetic residents, vehicle registrations, contacts and incidents. Never commit credentials, resident exports, database files or sensitive logs.
4. Run `npm run build`, `npm test` and `npm run test:live` using compatible Node 24. Document browser/manual test results where relevant.
5. Open a PR using the repository template; request an independent Connect IT review for security, data migration and operational effects.
6. Test on a non-production environment. Building management signs off changes affecting operational workflows or parking data.
7. Only authorised maintainers merge into the protected production branch and deploy using the agreed release procedure. Record release version, migration steps, rollback and post-release checks.
8. Monitor after deployment and update the ticket/operations log.

## Change safety
- No direct commits to production, force pushes, or unreviewed schema/data changes.
- For incidents, occupancy, temporary bay allocations and archives, test concurrent edits, revisions, history preservation and access permissions.
- Preserve the distinction between the currently hosted Sites version under `reference/live-site` and the standalone candidate at repository root. The current live data is not in this repository.
- SQLite in the standalone candidate is a single-instance architecture. Consult the architecture document before proposing scale-out.
- Never transfer live records into a local device or issue/PR attachment without authorisation and an approved secure process.
- For emergencies, Connect IT follows an incident procedure, documents any expedited fix, and completes retrospective review.

## Suggested setup (not automatically enforced by this file)
- Protect `main` with PR reviews, passing GitHub Actions checks, no force pushes and restricted deployments.
- Add an organisation-approved production environment with reviewer gates.
- Keep secrets solely in the approved hosting/secret manager.
- Set up monitoring, off-host encrypted backup automation and restore drills before production cutover.
- Configure individual contributor access, named Connect IT reviewers and a documented owner of the domain/hosting/billing.

See [handover lifecycle](docs/HANDOVER_AND_OPERATIONS.md), [architecture](docs/ARCHITECTURE.md) and [review guide](docs/REVIEW_GUIDE.md).
