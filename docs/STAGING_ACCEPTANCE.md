# M-City B2: staging acceptance and IT handover

**Status: staging candidate, not a live release.** Use an isolated copy, synthetic data and test accounts. Keep the existing site and repository visibility unchanged. Nothing here approves hosting spend, sends resident data, or authorises a production cutover.

## Evidence to record on the final staging revision

| Check | Pass evidence |
| --- | --- |
| Dashboard | At laptop and iPhone widths, the parking counts and incident summary sit under the heading in a predictable order. Test one row selection and one incident action. Compare the bay map to the approved B2 plan if an orientation concern persists. |
| Identity | Provision an administrator through the authorised shell. Enrol, approve, sign in, revoke and recover a staff passkey using the intended concierge setup. Confirm staff can do their work and viewers cannot save. |
| Viewer privacy | Test a synthetic resident, archive and incident as a viewer. Obtain management approval for the minimum fields they need. Recommendation: give preview viewers bay and status only; use a passkey-protected role for names, phones, email addresses and registrations where required. Current viewer access is unchanged by this candidate. |
| Recovery | Create a notice and temporary allocation, close the case, generate an archive and back up the database. Restore from a protected copy outside the host in a separate environment. Compare counts **and record identifiers/relationships** for the register, archives, audit records, cases and case events. Spot-check the full incident and an older archive, then confirm normal sign-in and save. Record the elapsed time. |
| Operations | Assign named owners for account recovery, backup failure alerts, hosting health and rollback. Set a recovery time and acceptable data-loss window. Confirm scheduled encrypted backups, locked off-host retention, separate custody of the recovery key and a successful alert drill. See [encrypted recovery](ENCRYPTED_RECOVERY.md). |
| Host settings | Run `node scripts/preflight.mjs` in the hosting shell as the app user. It must report no failures. For Fly.io, follow [DEPLOY_FLY.md](DEPLOY_FLY.md). |
| Release checks | Rerun build and tests on the merged release candidate. Resolve prior redacted secret-scan findings without copying values into reports; rotate any real credentials. Verify dependency and security checks, actual host settings, and an independent security review before production. |

## Check the layout locally

On the candidate branch, run `npm ci`, `npm run build` and `npm start` against a **new test database**. Use the browser URL printed by the local server setup, not the old staff URL. At laptop width, the summary should read as a single row beneath the Overview heading. On a phone, the incident card should sit beneath the count cards without overlapping navigation. Restart the server after rebuilding so it loads the latest UI assets.

## Cutover rule

The standard register import **does not transfer incident history or archives**. Use the full migration path documented in the README. After the last rehearsal, agree a short edit pause for the final export. Keep the old instance available for rollback until the building manager and Connect IT accept the replacement. Do not put real resident records into GitHub, local review artifacts or third-party AI tools.
