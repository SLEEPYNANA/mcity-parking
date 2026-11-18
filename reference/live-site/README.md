# Sanitized live-site reference

Source provenance: Sites source commit `8ffd2d9484283e378961e351fb2157b647cf3af2`, recovered 19 November 2026. This is the source snapshot associated with the latest viewer-protection change, not a new live deployment.

Sanitization: resident spreadsheet seed replaced with synthetic test rows; owner email in Worker replaced with `owner@example.test`; source Git metadata, generated builds, hosting identity, secrets and runtime records excluded. Functional source and SQL are retained. Tests now provide the owner email header required by the newer permission boundary and include viewer-write checks. These test adjustments are review-only.

Run `npm run build && npm test` from this directory with Node 24. The Worker expects platform-verified identity plus a D1 DB binding; local tests emulate those with in-memory SQLite. Do not expose a raw header-trusting Worker as a standalone public service.

Source includes cards/map/register, incidents, history, owner-only writes and viewer UI. Production resident data is deliberately absent. Refer to ../../docs/ARCHITECTURE.md and ../../docs/REVIEW_GUIDE.md for scope and limitations. This directory is reference material and is excluded from the standalone Docker image.
