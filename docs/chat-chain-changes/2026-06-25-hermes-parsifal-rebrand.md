---
date: 2026-06-25
commit: 5c3afc2 (rename) · 5791e49 (env-var flip)
feature: Hermes -> Parsifal codebase rebrand + HERMES_* -> PARSIFAL_* env-var rebrand
impact: No runtime behavior changed. All Web-UI-owned code, paths, routes, package metadata, and environment-variable handling now use the Parsifal name. The external hermes-agent engine contract is fully preserved -- the engine still launches via the `hermes` CLI, reads `%LOCALAPPDATA%\hermes` / `~/.hermes`, and continues to receive `HERMES_*` environment variables -- so existing engine installs keep working without coordination.
---

This rebrand renames everything this repository *owns* from Hermes to Parsifal
while leaving the external AI engine boundary untouched. The repo is the
Parsifal Web UI + BFF + thin bridge client (formerly "hermes-web-ui"); the real
engine is the separately installed `hermes-agent` PyPI package that the bridge
discovers and imports. That engine, its `hermes` CLI binary, its
`%LOCALAPPDATA%\hermes` / `~/.hermes` config home, and its bridge/socket
protocol are external contracts that cannot be renamed without breaking the
engine, so they are deliberately preserved.

## Phase A -- code, path, and metadata rename

A boundary-aware transform renamed `Hermes`/`hermes` -> `Parsifal`/`parsifal`
across all owned text files: UI strings, internal identifiers, comments, docs,
`.bat` scripts, the npm package name (`hermes-web-ui` -> `parsifal-web-ui`),
bins (`parsifal-web-ui.mjs`, `parsifal-web-ui-mcp.mjs`), and BFF route paths
(`/api/hermes/*` -> `/api/parsifal/*` on both client and server). 606 files were
content-renamed and 358 paths were renamed (directories `services/hermes/` ->
`services/parsifal/`, etc.), with imports updated to follow.

Protected boundary tokens were masked before replacement so they survived
verbatim: the literal `hermes` CLI binary name, the `hermes-agent` engine
package, the `.hermes` / `%LOCALAPPDATA%\hermes` home paths, all `HERMES_*`
environment-variable key names, the engine's snake_case Python modules
(`hermes_state`, `hermes_cli`, `hermes_constants`), and the bridge entry file
`hermes_bridge.py` (moved into `services/parsifal/agent-bridge/python/` but
kept its protected basename so the Node manager still references it correctly).

## Phase B -- environment-variable rebrand (dual-read + set-both)

Environment variables were rebranded under a uniform, classification-robust
policy that is safe regardless of whether a given variable is "owned" by the
Web UI or is part of the engine contract:

- **Every read** resolves `process.env.PARSIFAL_X ?? process.env.HERMES_X` --
  the new name wins, the old name still works as a fallback.
- **Every write into a child-process env block** sets **both** `HERMES_X`
  (required -- the external engine reads it) **and** `PARSIFAL_X` (so our own
  dual-reading code and the in-repo bridge prefer the new name).
- Repo-owned config (`.env.local`, `.bat`, `nodemon.json`, `vite.config.ts`)
  and docs emit the canonical `PARSIFAL_X` name and note `HERMES_X` as a
  deprecated alias.

Because every child-process write still sets `HERMES_*`, the engine never breaks
even if a variable was misclassified -- the safety guarantee holds without
having to perfectly partition the ~130 variables across the codebase. Non-env
identifiers that merely share the `HERMES_` text prefix were preserved:
JavaScript constants (`HERMES_SUBCOMMAND_PROFILE_NAMES`), wire-protocol /
prompt-block markers, socket and endpoint string literals, and engine module
imports. Vite client variables were mirrored as `VITE_PARSIFAL_*` alongside the
existing `VITE_HERMES_*` since those are inlined at build time from
`import.meta.env`.

## Verification

Both phases were verified at zero regressions: server `tsc --noEmit` exits 0 and
the client app `vue-tsc -p tsconfig.app.json` exits 0; the desktop package has no
syntax errors (its remaining standalone-`tsc` diagnostics are pre-existing
ambient-type noise). The serialized server test suite returns the exact same 13
failing files with identical per-file counts as the pre-rename baseline -- all 13
are pre-existing, Windows-environment-specific failures (absolute `cmd.exe`
paths, PowerShell shell syntax, `taskkill` vs `SIGTERM`, symlink `EPERM`,
drive-letter/separator differences, SQLite "database is locked", `where.exe`
detection) and are unrelated to the rebrand. One genuine rename regression was
found and fixed during the work (`profiles-routes`: a reserved-profile value was
over-renamed), and a pre-existing dangling `tsconfig.website.json` reference was
removed to unblock the build and test toolchain.

## Self-contained packaging note

The desktop package (`packages/desktop/`) already implements self-contained
runtime bundling and was renamed alongside the rest: `prepare:runtime` fetches
CPython + Node + MinGit, pip-installs the `hermes-agent` engine into the bundled
Python, patches/prunes it, and tarballs the result for the app to download and
run on first launch -- never touching a system-installed `%LOCALAPPDATA%\hermes`.
The server already honors `HERMES_BIN` / `HERMES_AGENT_ROOT` /
`HERMES_AGENT_BRIDGE_PYTHON` via environment, so a bundled engine can be driven
purely through configuration. No code change was needed to enable this; running
the bundling pipeline is a build/deploy step with external prerequisites (large
runtime downloads, the engine PyPI package, a model API key, the Power BI MCP
server).
