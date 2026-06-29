---
date: 2026-06-25
pr: pending
feature: Cartus billing + Lodestar scrub agent tools
impact: The Parsifal agent can now run the Cartus billing pipeline and the Lodestar shipment scrub as MCP-exposed BFF endpoints, scoped per signed-in user, with composable read/preview primitives alongside the deterministic full-run actions.
---

Two Windows desktop tools are now driven by the agent through BFF routes that the
bundled self-MCP exposes via OpenAPI (`hermes_api_request`). Each route runs with
`ctx.state.user`, isolates output under `demo-workspaces/<email>/`, and is gated by
`assertToolAllowed` (super_admin, or an email allowlist; unset/empty allowlist =
any authenticated user).

Engines run headless as separate `.exe` processes spawned by
`services/parsifal/headless-tool.ts` (no shell for `.exe`; JSON manifest parsed
from the final stdout line). SQL access stays Windows Integrated auth (shared host
identity) — the credential resolution is isolated so per-user Kerberos/Azure-AD SQL
can drop in later without touching callers. Lodestar's Microsoft Graph use
(OneDrive upload, `--drafts`) remains per-user delegated and separate from the web
SSO.

Action layer (deterministic "commit"):
- `POST /api/parsifal/cartus/billing-runs` — full SQL pull + invoice package export.
- `GET  /api/parsifal/cartus/billing-runs` — list the user's prior runs.
- `POST /api/parsifal/lodestar/scrub-runs` — scrub a workspace report (path-containment enforced).
- `GET  /api/parsifal/lodestar/scrub-runs` — list the user's prior runs.

Composable read/preview primitives (explore / what-if, no files written):
- `POST /api/parsifal/cartus/queries` — inspect classified rows (status/company/flag filters, capped).
- `POST /api/parsifal/cartus/fee-previews` — recomputed fee tally with entity exclusions.
- `POST /api/parsifal/lodestar/analyses` — flagged rows + supplier grouping with grace/exclude overrides.

Guardrails: no free-form SQL (fixed parameterized month pull + in-memory filtering),
row caps (default 200, hard cap 1000) on both .NET and BFF sides, per-run isolated
scratch dirs for inspect/preview to avoid concurrent same-month collisions.

New env: `CARTUS_NATIVE_EXE`, `LODESTAR_NATIVE_EXE` (engine paths; default to the
project Release build with Debug fallback), `CARTUS_ALLOWED_EMAILS`,
`LODESTAR_ALLOWED_EMAILS` (comma/space-separated; unset = any authenticated user).
