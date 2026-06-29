# Worktree Runbook

Use a separate git worktree for agent changes so local user work remains
untouched.

## Create A Worktree

```bash
git fetch origin --prune
git worktree add -b codex/<short-topic> ../worktrees/parsifal-web-ui-<short-topic> origin/main
cd ../worktrees/parsifal-web-ui-<short-topic>
```

If the repository uses a fork remote, push to the remote requested by the task.
Do not rewrite or reset unrelated branches.

## Install

```bash
npm ci --ignore-scripts
npm rebuild node-pty
```

Desktop package dependencies are separate:

```bash
npm ci --prefix packages/desktop --no-audit --no-fund
```

## Isolated Runtime

Use per-worktree state and ports to avoid colliding with a running local app:

```bash
export PORT=18648
export PARSIFAL_WEB_UI_HOME="$PWD/.tmp/parsifal-web-ui"
export PARSIFAL_WEBUI_STATE_DIR="$PARSIFAL_WEB_UI_HOME"
export UPLOAD_DIR="$PWD/.tmp/uploads"
npm run dev
```

`PARSIFAL_WEB_UI_HOME` (legacy alias: `HERMES_WEB_UI_HOME`) and `PARSIFAL_WEBUI_STATE_DIR` (legacy alias: `HERMES_WEBUI_STATE_DIR`) isolate state to the worktree directory.

Do not point `PARSIFAL_WEB_UI_HOME` at a user's real `~/.parsifal-web-ui` when a task
only needs local verification.

## Browser Checks

For browser-visible changes:

```bash
npm run test:e2e
```

Prefer existing Playwright fixtures and mocked backend services. Add real-service
requirements only when the behavior cannot be represented with mocks.

## Cleanup

After a PR is pushed and no more local work is needed:

```bash
git worktree remove ../worktrees/parsifal-web-ui-<short-topic>
```

Only remove the worktree you created.
