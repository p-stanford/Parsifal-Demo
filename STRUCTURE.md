# Parsifal Demo — Project Structure

This is a web-based AI chat demo built for Parsifal Corp. It wraps the **Parsifal Agent** (a local AI gateway) with a custom Vue 3 frontend and a Koa BFF (backend-for-frontend), adds Microsoft SSO login, and connects to a **Power BI MCP server** so users can build Power BI reports through chat.

---

## How It Runs

| Script | What it does |
|---|---|
| `Parsifal.bat` | **Unified entry point** — interactive menu + optional subcommand (`start`, `update`, `stop`, `setup`, `dev`, `build`) to run any demo operation |
| `Setup Tunnel.bat` | One-time Cloudflare named-tunnel setup |
| `Start Demo (Tunnel).bat` | Build-if-needed + Cloudflare tunnel + Parsifal server on :8647 |
| `Build and Run.bat` | Full production build then restart the BFF on :8647 |
| `Start Dev Server.bat` | Vite dev client (:8649) + nodemon BFF (:8647) with hot reload |
| `Update Demo.bat` | Rebuild + hot-swap the :8647 BFF into the ALREADY-RUNNING tunnel (same URL); leaves cloudflared + gateway untouched; aborts without restarting if the build fails |
| `Stop Demo.bat` | Kill the Node BFF, Cloudflare tunnel, and Parsifal gateway |

**Ports:**
- `:8647` — BFF (Koa server, production)
- `:8649` — Vite dev client (dev mode only)
- `:8642` — Parsifal Agent gateway (started separately via `parsifal gateway run`)
- Cloudflare tunnel exposes :8647 externally via a `trycloudflare.com` URL

---

## Architecture & Data Flow

Three processes cooperate:

1. **Vue 3 SPA** (`packages/client`) — served as static files by the BFF in prod, or by Vite on `:8649` in dev.
2. **Koa BFF** (`packages/server`) — REST under `/api/*` + Socket.IO for chat streaming. Base default port `:8648`; **demo mode uses `:8647`**; Vite dev client is `:8649`.
3. **Parsifal Agent gateway** (`:8642`) — the actual LLM agent, started separately.

```mermaid
graph LR
  Browser["Vue 3 SPA"] -->|REST + Socket.IO| BFF["Koa BFF"]
  BFF -->|SSE /v1/responses| GW["Parsifal gateway :8642"]
  BFF -->|IPC/TCP 18765| Bridge["Python hermes_bridge.py"]
  Bridge --> GW
  GW -->|MCP stdio| MCP["powerbi + parsifal-web-ui-mcp"]
  BFF --> DB[(SQLite)]
  CF["Cloudflare tunnel"] --> BFF
```

**Chat run flow:** the browser emits a Socket.IO `run` on the `/chat-run` namespace → `ChatRunSocket` (`services/parsifal/run-chat/index.ts`) resolves the profile, checks session ownership, and queues if the session is already working → dispatches to one of three paths:
- **api_server** (`handle-api-run.ts`) — builds the system prompt, loads compressed history, POSTs upstream `/v1/responses` (SSE), maps frames via `response-stream.ts`.
- **cli bridge** (`handle-bridge-run.ts`) — streams through the Python `hermes_bridge.py` over IPC/TCP (`127.0.0.1:18765` on Windows).
- **coding agent** — Claude Code / Codex runs.

Streamed events (`message.delta`, `reasoning.delta`, `tool.started/completed`, `run.completed/failed`) are emitted back over Socket.IO to every client in the session room. Note: browser↔BFF streaming is **Socket.IO**, not SSE — SSE only exists upstream (BFF↔gateway).

---

## Root Files

| File | Purpose |
|---|---|
| `.env.local` | All secrets and config — Microsoft OAuth creds, demo mode flags, workspace paths, Cloudflare URL. **Never commit this.** |
| `package.json` | Monorepo root. All `npm run` scripts live here. |
| `package-lock.json` | npm lockfile. |
| `vite.config.ts` | Vite build config for the Vue client. |
| `tsconfig.json` | Root TypeScript config (references app + node). |
| `tsconfig.app.json` | TS config for the Vue client code. |
| `tsconfig.node.json` | TS config for server/scripts. |
| `nodemon.json` | Nodemon config for dev server auto-restart. |
| `cloudflared.exe` | Cloudflare tunnel binary. Run manually or via a separate terminal. |
| `.gitignore` | Git ignore rules. |

---

## `packages/`

The monorepo source. Four packages matter for the demo; `website` and `desktop` are unused here.

### `packages/client/` — Vue 3 Frontend
The chat UI. Built with Vue 3 + Vite + TypeScript.

| Subfolder | What's in it |
|---|---|
| `src/components/` | All Vue components (chat panel, sidebar, auth screens, layout) |
| `src/views/` | Top-level page views (chat, login, settings) |
| `src/stores/` | Pinia stores — chat state, session state, app config |
| `src/api/` | API client that calls the BFF |
| `src/router/` | Vue Router routes |
| `src/composables/` | Shared Vue composables |
| `src/i18n/` | Internationalization strings (English + others) |
| `src/styles/` | Global CSS |
| `src/types/` | TypeScript type definitions |
| `src/utils/` | Misc utility functions |

**Architecture notes:**
- Stack: Vue 3 Composition API + Pinia + Naive UI; hash-history router (`createWebHashHistory`) with ~26 lazy routes under `/parsifal/*`.
- Entry: `src/main.ts` (reads URL login token into `window.__LOGIN_TOKEN__`, applies theme classes pre-mount); `src/App.vue` (NaiveUI providers, sidebar, auth listeners, health polling).
- HTTP: `src/api/client.ts` — single `fetch` wrapper with Bearer JWT (`hermes_api_key`) and `X-Parsifal-Profile` header; 401/403 → router redirect.
- Chat transport: `src/api/parsifal/chat.ts` — Socket.IO to `/chat-run` (+ `/global-agent`); emits `run`/`resume`/`abort`/`approval.respond`/`clarify.respond`.
- Key stores (`src/stores/parsifal/`): `chat.ts` (~3,456 lines — all session/message + streaming state), `app.ts` (health, model groups, selected model), `settings.ts` (server config mirror), `profiles.ts`, `group-chat.ts`, `kanban.ts`.
- Key components: `views/parsifal/ChatView.vue` → `components/parsifal/chat/ChatPanel.vue` (main UI), `ChatInput.vue` (attachments, voice, model selector), `VirtualMessageList.vue`.

### `packages/server/` — Koa BFF
The backend that sits between the browser and Parsifal Agent. Handles auth, file uploads, proxying, and all `/api/*` routes.

| Subfolder | What's in it |
|---|---|
| `src/routes/` | Koa route definitions — auth, chat-run, upload, MCP, sessions, etc. |
| `src/controllers/` | Route handler logic (thin layer, calls services) |
| `src/services/` | All business logic. Key ones: |
| `src/services/parsifal/` | Everything Parsifal-related: profile management, run-chat socket handling, agent bridge, MCP config, Power BI workspace browser |
| `src/services/parsifal/run-chat/` | Core chat run pipeline — takes a user message, streams it through Parsifal, emits socket events back to the browser |
| `src/services/agent-runner/` | Handles Claude Code and Codex coding agent runs |
| `src/services/demo-workspace.ts` | Creates and manages per-user workspace folders under `demo-workspaces/` |
| `src/db/` | SQLite database — sessions, messages, users, usage |
| `src/lib/` | Shared utilities: `llm-prompt.ts` (system prompt builder), `llm-json.ts`, context compressor |
| `src/middleware/` | Koa middleware (auth, static compression) |
| `src/config.ts` | Server config — reads env vars, sets ports and paths |
| `src/demo-mode.ts` | Demo mode flag and route restrictions |
| `src/security.ts` | Security middleware |
| `src/index.ts` | Server entry point |

**Architecture notes:**
- Entry `src/index.ts`: Koa + middleware (CORS, bodyParser, security), `registerRoutes()`, HTTP server, then Socket.IO namespaces (`/chat-run`, group-chat). Also boots AgentBridgeManager, skill-injector, MCP auto-inject, LAN discovery, gateway autostart, session-deleter.
- `src/routes/index.ts`: public routes (health, webhooks, Microsoft SSO, TTS) → `[requireUserJwt, resolveUserProfile]` → ~40 protected routers (sessions, profiles, MCP, chat-run, group-chat, Cartus, Lodestar, PowerBI, write-gate, coding agents).
- Run-chat pipeline (`src/services/parsifal/run-chat/`): `index.ts` (`ChatRunSocket` orchestrator + queueing), `handle-api-run.ts`, `handle-bridge-run.ts` (~1,500 lines, most complex), `response-stream.ts` (SSE→state/event mapping), `compression.ts` (context-window management), `types.ts` (`SessionState`, `ChatRunSource` = api_server | cli | coding_agent | global_agent).
- Agent bridge (`src/services/parsifal/agent-bridge/`): `client.ts` opens a raw IPC/TCP socket to the Python `hermes_bridge.py` (`tcp://127.0.0.1:18765` on Windows), exchanging JSON frames for chat, MCP CRUD, and context estimates; `manager.ts` supervises the bridge process.
- `src/config.ts` also holds hardcoded paths to the Cartus and Lodestar **.NET executables** used for headless billing/scrub runs.

### `packages/skills/` — Custom Skills
Skill plugins the Parsifal agent can invoke. Each subfolder is one skill, defined as a pure `SKILL.md` playbook (markdown instructions, no code) — the agent follows it and calls the relevant MCP tools / local Web UI endpoints.

| Skill | What it does |
|---|---|
| `parsifal/lodestar-scrub/` | Weekly Lodestar supplier-scrub playbook — orchestrates the generic `relo_*` MCP verbs with `source:'lodestar'` (report hygiene, dedupe, per-supplier xlsx, email drafts) |
| `parsifal/cartus-billing/` | Monthly Cartus billing-review playbook — `relo_*` verbs with `source:'cartus'` (invoice classification, per-row include/hold, official export, email drafts) |
| `apikey-image-gen/` | Image generation/editing via `POST /api/parsifal/media/apikey-image-generate` (default provider fun-codex) |
| `grok-image-to-video/` | Animates a local image to MP4 via xAI Grok Imagine (`POST /api/parsifal/media/grok-image-to-video`) |
| `hyperframes/` | AI video via HyperFrames HTML/CSS/JS compositions rendered to MP4 (npx hyperframes) |
| `markdown-viewer/` | Rich Markdown/diagram visualization (Vega, UML, BPMN, infographics) |
| `remotion/` | Code-based AI video via Remotion + React rendered to MP4 |

### `packages/desktop/` — Electron wrapper (not used in demo)
Desktop app build scripts. Irrelevant for the web demo.

### `packages/website/` — Marketing site (not used in demo)
Public website source. Irrelevant for the demo.

---

## `demo-workspaces/`

Per-user file sandboxes created automatically when a user logs in (demo mode only). Each subfolder is named after the user's email address.

```
demo-workspaces/
  rzhou@parsifalcorp.com/
    chat-history/     ← JSONL files mirroring the user's chat sessions
    shared-files/     ← files the agent has access to for that user
    uploads/          ← files the user uploaded
```

Controlled by `PARSIFAL_DEMO_WORKSPACE_ROOT` in `.env.local`.

---

## `PowerBI Chat Reports/`

Output directory for all Power BI agent runs. New runs are created here automatically.

```
PowerBI Chat Reports/
  Run 6 - 2026-06-24T12-44-35-714Z/    ← a complete agent run output
    <project-name>/
      <project-name>.pbip
      <project-name>.Report/
      <project-name>.SemanticModel/
      <project-name>.zip
  Run 2 - 2026-06-23T13-04-15-106Z/
  Archived Reports (June 2026)/         ← old reports moved off the Desktop
  PowerBI Chat Tool Transcripts - 2026-06-23 094809/   ← pre-demo transcripts
```

Controlled by `POWERBI_OUTPUT_ROOT` in `.env.local`.

---

## `scripts/`

Node.js utility scripts run via `npm run` or directly.

| Script | What it does |
|---|---|
| `build-server.mjs` | Bundles the Koa server with esbuild into `dist/server/` |
| `generate-openapi.mjs` | Generates `docs/openapi.json` from TSOA decorators |
| `harness-check.mjs` | Sanity checks the project structure |
| `run-five-powerbi-chats.mjs` | Automated script that fires 5 parallel Power BI chat runs via the socket API — used for demo prep/testing |

---

## `bin/`

MCP server entry points.

| File | What it does |
|---|---|
| `parsifal-web-ui.mjs` | CLI daemon manager for the Web UI server (start/stop/restart/status/update, PID file, auto-generated auth token, cross-platform port handling). Default port 8648; demo mode 8647 |
| `parsifal-web-ui-mcp.mjs` | MCP stdio server (JSON-RPC over stdin/stdout) exposing 3 tool groups: `hermes_api_openapi_get` (OpenAPI catalog), `hermes_api_request` (call any `/api/*`, validated against the spec), and 14 `hermes_lan_*` tools (LAN discovery, terminals, exec, file transfer). Auto-injected into the Parsifal agent config |

---

## `dist/`

Build output. Generated by `Build and Run.bat` / `npm run build`. **Do not edit manually.**

```
dist/
  client/     ← compiled Vue app (static files served by the BFF)
  server/     ← bundled Koa server (index.js is what node runs)
  data/       ← static data files
  skills/     ← compiled skill plugins
```

---

## `tests/`

Test suite. Not used in normal demo operation.

```
tests/
  client/     ← Vitest unit tests for Vue components and stores
  server/     ← Vitest unit tests for server services
  desktop/    ← Desktop-specific tests
  e2e/        ← Playwright end-to-end tests
```

---

## `docs/`

Internal developer documentation. Not needed to run the demo.

- `agent-runner.md` — how coding agent runs work
- `cli-chat-sessions.md` — session/history architecture
- `openapi.json` — generated OpenAPI spec for the BFF
- `chat-chain-changes/` — changelog entries for upstream Parsifal Web UI PRs
- `harness/` — AI harness/PR review docs

---

## `node_modules/`

npm dependencies. Auto-managed. Never edit.

---

## `.github/`

GitHub Actions workflows (CI, desktop releases). Not relevant for local demo use.

---

## External Dependencies (not in this folder)

| What | Where | Notes |
|---|---|---|
| Parsifal Agent gateway | `%LOCALAPPDATA%\parsifal\hermes-agent\` | Start with `parsifal gateway run --replace --accept-hooks` → listens on :8642 |
| Parsifal agent config | `%LOCALAPPDATA%\parsifal\config.yaml` | Has MCP server registrations, model config, API key |
| Power BI MCP server | `C:\Users\RZHOU\powerbi-pbir-mcp\` | Python MCP server; registered in parsifal config.yaml |
| Model | GPT-5.5 via `openai-codex` provider | Configured in parsifal config.yaml |
