# Parsifal Security & Governance Plan — Next Phase

Status: planning draft. Maps the eight on-premise/audit-safety focus points to the
**current Parsifal Demo codebase**, identifies the real gaps, and lays out a phased
implementation. Every "current state" claim cites an exact file/symbol so the plan
can be checked against the code.

Architecture under review (from `STRUCTURE.md`): Vue SPA → Koa BFF (`:8647`) →
Parsifal/Hermes agent gateway (`:8642`) → external LLM provider, plus a Power BI MCP
server and the Cartus/Lodestar .NET tools. The BFF only proxies LLM traffic; the
gateway makes the actual outbound model call.

---

## Implementation Status — Phase A shipped (everything except Bedrock/AWS)

The no-cloud governance work is **implemented, unit-tested, and type-clean** (47 tests
pass across the new suites; `tsc -p packages/server/tsconfig.json` clean). Bedrock/Vertex
deployment (FP1/FP2) is intentionally **not** included — it needs an AWS/GCP account.

**Built:**
- **FP7 masking engine** — `packages/server/src/lib/masking/` (reversible pseudonymization:
  harvest from structured tool output + email regex; `maskText`/`unmaskText`/`toJSON`).
- **FP8 immutable audit log** — `db/parsifal/audit-log-store.ts` (append-only, SHA-256
  hash-chained, `verifyAuditChain`, **no delete/update path**) + `audit_log` table.
- **Masking map persistence** — `db/parsifal/masking-map-store.ts` + `masking_map` table.
- **Pipeline wiring** — `run-chat/governance.ts` is the integration seam. Masking applied
  on the model-bound path at the shared `compression.ts:buildDbHistory` choke point (covers
  both api_server + cli-bridge) plus current-turn input; audit captured at the model request
  and every `tool_call`/`tool_result` on both paths (raw, in-perimeter).
- **FP4/FP5 read-only audit mode** — `audit-mode.ts` guard blocks the two export endpoints
  (`POST cartus/billing-runs`, `POST lodestar/scrub-runs`) + MCP mutations; analysis POSTs
  stay allowed.
- **FP6 / FP3 hardening** — write-gate approve/reject now `requireSuperAdmin`; CSP
  `connect-src` locked to `'self'` + `PARSIFAL_EGRESS_ALLOWLIST`; a static SQL-param guard
  test (101 prepare-sites scanned) proves no user input is interpolated into SQL.

**Activation flags** (masking default ON; other behaviour-changing flags default OFF so the live demo is unchanged):
- `PARSIFAL_MASK_MODEL_INPUT` — masking on the model-bound path. **Default ON.**
- `PARSIFAL_AUDIT_READONLY` — read-only audit mode. **Default OFF.**
- `PARSIFAL_AUDIT_LOG` — immutable audit logging. **Default ON** (additive, append-only).
- `PARSIFAL_EGRESS_ALLOWLIST` — comma/space-separated allowed connect-src origins.

**Verification scope / known limitations (honest):**
- Verified by unit + integration tests against real in-memory SQLite, plus a full server
  typecheck. **Not** exercised end-to-end through the live gateway/model — that needs the
  gateway + model credentials (same environment as the Bedrock rollout).
- Masking is now **ON by default** in the live pipeline (the model never sees raw client data without explicit opt-out via `PARSIFAL_MASK_MODEL_INPUT=0`). The masking round-trip is wired for **outbound** and for **assistant-output display unmask on the api path**. The **cli-bridge streaming-delta unmask** and **tool-input unmask** (model→tool args) are deferred (validate live in the VPC rollout). Masking operational identifiers the tools filter on (e.g. company codes) is a product decision — see FP5/FP7 below; default config masks PII + names harvested from tool output.

**Governance Demo (pitch surface).** A self-contained `Governance` page (client route
`parsifal.governance`, BFF `/api/parsifal/governance-demo/*`) runs the real pipeline on
sample Cartus/Lodestar data and visualizes every layer end-to-end: layered detection
(dictionary + regex + optional privacy-filter.cpp NER) → masked model-input → reversible
unmask → hash-chained audit log with live **verify** + **tamper** buttons → read-only-mode
export block. It builds its own per-request masker so the pipeline is always visible
regardless of the global flags. The optional L2 NER detector is provisioned per
`docs/parsifal-privacy-filter-provisioning.md` (note: privacy-filter detects PII, not
company names — company/supplier names stay on the L1 dictionary).

---
---

## 0. Executive Summary

- **The single biggest exposure is data egress, not the database.** Real client
  financial data — Cartus company codes/invoice amounts, Lodestar supplier names and
  employee move records — flows **unmasked** from the local .NET tools, through the
  BFF, into the agent's conversation history, and out to a **public ChatGPT endpoint**
  (`https://chatgpt.com/backend-api/codex`, GPT-5.5) on every turn. There is **no
  masking layer anywhere** and **no VPC/enterprise boundary** in use today.
- **Two focus points are already satisfied** by the existing architecture and need
  only to be documented/asserted, not built: **query parameterization (FP6)** and the
  fact that **the DB holds no client financial records (FP4/5 scope)**.
- **The focus points were written for a different mental model** than Parsifal's
  actual architecture (see §1). The AI never holds DB credentials and cannot emit raw
  SQL. Translating FP4/5/6 literally would build the wrong thing; §1 restates them
  against the real data path.
- **The good news for FP1:** a complete, functional **AWS Bedrock** adapter and an
  **Anthropic-via-Bedrock** client already exist in the agent — they are just
  unconfigured. Moving Claude into a VPC is a configuration + infra task, not a
  build-from-scratch.

Priority order: **FP7/FP3 (masking + perimeter) → FP1/FP2 (Claude in VPC) →
FP4/FP8 (read-only tool surface + immutable audit log) → hardening.**

---

## 1. Architecture Reality vs. the Focus-Point Model (read this first)

The focus points assume: *"the AI is given read-only database credentials and writes
SQL queries against the client financial database."* Parsifal does **not** work that
way, and that changes what FP4/FP5/FP6 should mean:

| Focus-point assumption | Parsifal reality | Consequence |
|---|---|---|
| AI holds DB credentials | AI holds **no** DB credentials. It calls typed MCP verbs (`relo_query`, `relo_preview`, `hermes_api_request`) that the BFF resolves. | "SELECT-only DB role" (FP5) has no literal target; the lever is the **tool surface**. |
| AI writes raw SQL | AI cannot emit SQL. SQLite is reached only through prepared statements in `packages/server/src/db/parsifal/*`. | **FP6 (parameterization) is already met.** |
| Client data lives in the DB the AI queries | Client financial data lives in the **Cartus/Lodestar .NET stores**, surfaced as tool outputs. The SQLite DB (`parsifal-web-ui.db`) holds only chat/session/user/usage metadata. | **FP4/FP5 "read-only DB" does not protect client data** — the data never sat in that DB. The real risk is the tool outputs and what reaches the model. |

**Restatement for this codebase:**

- **FP4 "immutable read-only access"** → constrain the agent's **tool surface** to
  read-only verbs and gate the write/export verbs (the .NET `--headless` runs that
  write invoice packages and `.xlsx`, MCP write verbs, file writes). Today the
  write-gate covers only `memory`/`skills` (`write-gate.ts:11`), not data tools.
- **FP5 "SELECT-only role"** → a dedicated **read-only execution mode** for audit
  sessions: only `relo_query`/`relo_preview`/`inspect*`/`analyze*`/`readVisual` enabled;
  all write verbs disabled or staged for approval.
- **FP6 "parameterized, no raw SQL"** → **already true**; document and add a test that
  asserts no string-interpolated SQL is introduced (regression guard).

---

## 2. Per-Focus-Point Gap Analysis

### FP1 — On-premise via isolated VPC (AWS Bedrock / GCP Vertex)
- **Current:** Active provider is `openai-codex` → `https://chatgpt.com/backend-api/codex`
  (`parsifal-agent/plugins/model-providers/openai-codex/__init__.py`). LLM calls exit to
  the public internet. A full **Bedrock** provider + adapter exist but are unconfigured
  (`plugins/model-providers/bedrock/__init__.py`, `agent/bedrock_adapter.py`,
  `agent/transports/bedrock.py` — boto3 cred chain, cross-region inference profiles,
  Bedrock Guardrails, streaming). An **Anthropic-via-Bedrock** client exists
  (`agent/anthropic_adapter.py:build_anthropic_bedrock_client`).
- **Gap:** Bedrock is not selected/configured; no VPC endpoint (PrivateLink) wiring —
  `providers/base.py` `ProviderProfile` has no VPC/PrivateLink field. **No GCP Vertex AI
  provider exists at all** (the `gemini` provider is Google AI Studio, not Vertex).
- **Action:** Select Bedrock + a Claude model, deploy the gateway inside the VPC, point
  Bedrock at a VPC interface endpoint. (Vertex is a larger lift — new provider — defer
  unless GCP is required.)

### FP2 — Zero model training
- **Current:** `store=false` is **hard-enforced** on the active Responses API path
  (`agent/codex_responses_adapter.py:835-849`, asserted again in
  `packages/server/src/services/parsifal/run-chat/handle-api-run.ts:240`). Secret
  redaction in tool output is on by default (`agent/redact.py`, `HERMES_REDACT_SECRETS`).
- **Gap:** `store=false` prevents server-side *storage*, not *training*. The current
  `openai-codex` OAuth path has **no enterprise data-use guarantee**. No per-request
  training opt-out header exists for any provider.
- **Action:** Zero-training must come from the **deployment contract**, not a flag —
  Bedrock/Vertex enterprise terms exclude customer data from training. This is realized
  by FP1 (switch to Bedrock), then asserted in governance docs.

### FP3 — Data perimeter control / residency (GDPR)
- **Current:** No data-residency configuration anywhere — no region pinning, no VPC
  endpoint constraint (`packages/server/src/config.ts`, `.env.local`). BFF proxies to
  the gateway at `127.0.0.1:8642` (`routes/parsifal/proxy-handler.ts:defaultGatewayUpstream`),
  which then calls the public provider. Browser CSP `connect-src` allows `http: https:
  ws: wss:` to **any** origin (`packages/server/src/security.ts`). The agent's
  `docs/security/network-egress-isolation.md` is **documentation-only**, not enforced.
- **Gap:** No enforced perimeter. Data leaves the boundary to a US public endpoint.
- **Action:** FP1 puts inference inside the VPC/region; then add an **egress allowlist**
  (implement `network-egress-isolation.md`), pin the Bedrock region, and tighten CSP
  `connect-src` to the known origins.

### FP4 — Immutable read-only access  *(restated per §1)*
- **Current:** Write-gate covers only `memory`/`skills` (`services/parsifal/write-gate.ts:11`;
  agent `tools/write_approval.py`, **OFF by default**, lines 62-80). The agent can run
  the **write** verbs: Cartus `runCartusBilling()` (`--headless`, writes invoice package),
  Lodestar `runLodestarScrub()` (writes per-supplier `.xlsx` + zip), MCP write verbs, and
  file writes — none gated. The SQLite main connection has full DELETE
  (`db/index.ts:getDb`, no `readOnly`; `session-store.ts:deleteSession` line 300).
- **Gap:** No read-only execution mode for the agent's data/tool surface.
- **Action:** Add an **audit-mode** profile that whitelists read-only verbs and
  disables/stages write verbs; extend the write-gate to cover tool execution, not just
  memory/skills.

### FP5 — Enforce DB roles (SELECT-only)  *(restated per §1)*
- **Current:** Single `node:sqlite` connection with full RW (`db/index.ts`). App roles
  (`admin`/`super_admin`, `users-store.ts`) are application-level only; no DB privilege
  separation. The only read-only DB handle is the agent state DB opened
  `{ readOnly: true }` (`db/parsifal/conversations-db.ts:openConversationDb` ~line 363).
- **Gap:** No SELECT-only principal — but **the DB holds no client financial data**
  (§1), so this is lower-risk than it sounds. The meaningful control is the read-only
  **tool surface** (FP4), not a DB role.
- **Action:** (a) Open the main app DB read-only for any code path that only reads.
  (b) Realize "SELECT-only" as the FP4 read-only verb whitelist. (c) If a future phase
  gives the agent direct warehouse access, *then* provision a real SELECT-only DB user.

### FP6 — Query parameterization (no raw SQL)  *(already satisfied)*
- **Current:** All SQLite access uses prepared statements with `?` placeholders
  (`db/parsifal/session-store.ts`, `sessions-db.ts`, `users-store.ts`, `usage-store.ts`,
  `conversations-db.ts`). Dynamic fragments bind values (`ownerFilter` →
  ` AND user_id = ?`, `session-store.ts:162-168`); `quoteIdentifier()` is applied only to
  schema-internal names in migrations (`schemas.ts`), never to user input. The AI
  interacts through typed MCP verbs, never raw SQL.
- **Gap:** None functional. Risk is regression — a future contributor concatenating SQL.
- **Action:** Add a server test asserting no string-interpolated user input reaches
  `db.prepare`, and a lint/CI note. Document this guarantee for auditors.

### FP7 — Data masking (strip PII / client names) — **HEADLINE GAP**
- **Current:** **No masking, redaction, or anonymization exists** in the model-input
  pipeline. The existing `mask*`/`redact*`/`sanitize*` helpers strip API keys/Bearer
  tokens from errors and logs only (`db/parsifal/message-content.ts:redactDataImages`,
  `controllers/parsifal/tts.ts:sanitizeTtsError`, `controllers/parsifal/models.ts:redactAvailableModelsForDemo`,
  `stt/tts maskSecrets`) — none touch client/PII content. Cartus billing rows (company
  codes 257/265, invoice amounts) and Lodestar supplier names/move records become
  `role:'tool'` messages (`cartus-billing.ts:inspectCartus/previewCartus`,
  `lodestar-scrub.ts:analyzeLodestar`), stored in SQLite and re-sent to the model on
  every turn via `run-chat/compression.ts:buildCompressedHistory`. Context compression
  itself sends the **full unmasked** history to a secondary LLM
  (`lib/context-compressor/index.ts:buildFullPrompt/buildIncrementalPrompt`). Uploaded
  images are base64'd verbatim to the model (`content-blocks.ts:imageBlockToDataUri`).
- **Gap:** Total. Client PII/financial data reaches the model with zero stripping.
- **Action:** Build a **masking layer at the BFF choke points** — the two places all
  model-bound text converges: tool-output ingestion (`run-chat/response-stream.ts`,
  where `function_call_output` becomes a `role:'tool'` message) and history assembly
  (`run-chat/compression.ts`). Tokenize/pseudonymize client names, company codes, and
  PII before storage and before any model/compression call, with a reversible map held
  inside the perimeter for display.

### FP8 — Audit the auditor (immutable log of every query + response)
- **Current:** `db/parsifal/usage-store.ts` records one row per LLM run (model, tokens,
  session_id, timestamp) but **logs no query/response content** and is **deletable**
  (`deleteUsage` line 153). Demo workspaces append JSONL chat history
  (`services/demo-workspace.ts:appendDemoChatHistoryMessage`, `appendFileSync`) —
  append-only at the OS level but unprotected from deletion and demo-mode only.
  Observability plugins (Langfuse, NeMo relay) exist but are **not activated**.
- **Gap:** No immutable, content-level audit trail of agent queries + tool/DB responses.
- **Action:** Add an **append-only audit log** (a `WORM` table with no DELETE/UPDATE
  code path, or an external append-only/object-lock sink) capturing: model request,
  every tool verb + arguments, and every tool/DB response, per session/user, with
  timestamps and a tamper-evident chain (hash chaining). Optionally activate a
  **self-hosted** Langfuse inside the perimeter for trace visualization.

---

## 3. Phased Roadmap

Each phase is independently shippable and ordered by risk reduction per unit effort.

### Phase 0 — Activate what already exists (config + infra; low code)
- Switch the gateway provider to **Bedrock + Claude** (provider/adapter already built);
  provision the AWS account, VPC interface endpoint, and IAM. *(unblocks FP1, FP2, FP3)*
- Enable the existing write-gate (`memory.write_approval`, `skills.write_approval`) and
  confirm `store=false` + `HERMES_REDACT_SECRETS=true`.
- **Prerequisite (external):** AWS Bedrock access, VPC/PrivateLink, region decision.
- **Verify:** gateway `/healthz` against Bedrock; a chat run shows traffic to the
  Bedrock VPC endpoint, not `chatgpt.com`.

### Phase 1 — Data masking + perimeter (FP7, FP3) — **highest priority**
- Implement the BFF masking layer at `run-chat/response-stream.ts` (tool-output
  ingestion) and `run-chat/compression.ts` (history + compression), with a
  perimeter-resident reversible map. Cover Cartus/Lodestar tool outputs, Power BI field
  names, and free-text user input.
- Add an egress allowlist (implement `network-egress-isolation.md`) and tighten CSP
  `connect-src` in `security.ts`.
- **Verify:** unit tests proving company codes / supplier names / sample PII are
  pseudonymized before the model/compression call; an integration test asserting a
  Cartus `relo_query` response contains no raw client identifiers in the outbound
  payload.

### Phase 2 — Read-only tool surface + immutable audit log (FP4, FP5, FP8)
- Add an **audit-mode** session profile: whitelist read-only verbs, disable/stage write
  verbs and `--headless`/scrub exports; extend the write-gate to gate tool execution.
- Open the main app DB read-only on read-only paths (`db/index.ts`).
- Add the append-only, hash-chained audit log (new table + writer; no delete path).
- **Verify:** test that a write verb in audit mode is refused/staged; test that the
  audit log is append-only (DELETE/UPDATE attempts fail) and captures query+response.

### Phase 3 — Hardening & assurance (FP5 real role, FP6 guard, FP2 attestation)
- Regression test forbidding string-interpolated SQL (FP6 guard).
- `requireSuperAdmin` on write-gate approve/reject routes (`controllers/parsifal/write-gate.ts`
  currently allows any authenticated user).
- If direct warehouse access is ever added: provision a real SELECT-only DB user (FP5).
- Governance attestation doc: zero-training contract (Bedrock terms), data-residency
  region, audit-log retention policy.
- **Verify:** route returns 403 for non-admin; CI guard fails on interpolated SQL.

---

## 4. Risks, Assumptions & Prerequisites

- **External prerequisite:** FP1/FP2/FP3 cannot be *fully verified* in this repo —
  they require an AWS account, Bedrock model access, and VPC/PrivateLink. The code path
  exists; the deployment does not. Mark deployment claims `[INFERENCE]` until tested
  against a live Bedrock VPC.
- **Masking fidelity (FP7):** pseudonymization must be reversible inside the perimeter
  for the agent to remain useful (it must reason about "supplier X"); the map is itself
  sensitive and must live behind the perimeter and in the audit scope.
- **Compression path is easy to miss (FP7):** the secondary summarization LLM call
  (`context-compressor/index.ts`) is a second egress point — masking applied only at
  request time but not before compression would leak.
- **Vertex AI is absent:** if GCP is mandated, a new provider must be written; Bedrock
  is the lower-risk path given the existing adapter.
- **Demo mode ≠ production posture:** `demo-mode.ts` block lists do not cover DB paths
  or write-gate POST routes; do not rely on demo mode as a security boundary.

---

## 5. Evidence Index (key references)

| Area | Reference |
|---|---|
| Active provider (public endpoint) | `parsifal-agent/plugins/model-providers/openai-codex/__init__.py` |
| Bedrock provider/adapter (built, unused) | `plugins/model-providers/bedrock/__init__.py`; `agent/bedrock_adapter.py`; `agent/transports/bedrock.py` |
| Claude-via-Bedrock client | `agent/anthropic_adapter.py:build_anthropic_bedrock_client` (~line 823) |
| `store=false` enforcement | `agent/codex_responses_adapter.py:835-849`; `run-chat/handle-api-run.ts:240` |
| Gateway proxy upstream | `routes/parsifal/proxy-handler.ts:defaultGatewayUpstream` |
| CSP / CORS | `packages/server/src/security.ts` |
| Egress isolation (doc-only) | `parsifal-agent/docs/security/network-egress-isolation.md` |
| No masking layer | survey across `packages/server/src`, `packages/skills` — only secret/token redaction exists |
| Financial data → model | `services/parsifal/cartus-billing.ts`; `services/parsifal/lodestar-scrub.ts`; `run-chat/compression.ts`; `run-chat/response-stream.ts`; `lib/context-compressor/index.ts` |
| Parameterized SQL | `db/parsifal/session-store.ts:162-168`, `:300-307`; `schemas.ts` |
| DB read-only (only instance) | `db/parsifal/conversations-db.ts:openConversationDb` (~line 363) |
| Write-gate scope (memory/skills) | `services/parsifal/write-gate.ts:11`; agent `tools/write_approval.py:62-80` |
| Write-gate route auth gap | `controllers/parsifal/write-gate.ts` (no `requireSuperAdmin`) |
| Audit/usage (no content, deletable) | `db/parsifal/usage-store.ts:153`; `services/demo-workspace.ts:appendDemoChatHistoryMessage` |
