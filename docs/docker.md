# Docker Compose Guide

This repository ships an environment-variable driven Docker Compose setup.

## Quick Start

### Pull pre-built image (Recommended)

```bash
WEBUI_IMAGE=ekkoye8888/parsifal-web-ui docker compose up -d
docker compose logs -f parsifal-webui
```

Open: `http://localhost:6060`

### Build from source

```bash
docker compose up -d --build
docker compose logs -f parsifal-webui
```

## Services

This compose file runs a single service:

- `parsifal-webui` — Web UI dashboard with integrated Parsifal Agent runtime (pre-built image or built from source)

The Web UI container is built on the `nousresearch/hermes-agent` base image and uses the Parsifal CLI / agent bridge runtime for chat execution. By default it performs startup gateway checks/autostart for profiles, but no Parsifal gateway ports are exposed by this compose setup.

## Environment Variables

All key runtime settings are configured from compose variables.

| Variable | Default | Description |
|---|---|---|
| `PORT` | `6060` | Web UI listen port |
| `BIND_HOST` | `0.0.0.0` | Optional Web UI bind host. Defaults to IPv4 for stable WSL/Windows access. Set `::` explicitly if you want IPv6 listening. |
| `CORS_ORIGINS` | same host only | Comma- or space-separated cross-origin allowlist for HTTP, Socket.IO, and WebSocket requests. Set `*` only when you intentionally need legacy wildcard CORS. |
| `AUTH_JWT_SECRET` | `AUTH_TOKEN` | JWT signing secret override. Set a long random value for any public deployment. |
| `AUTH_PASSWORD_LOGIN_DISABLED` | unset | Disable public username/password and MCU password login when set to `1`, `true`, `yes`, or `on`. Use this for Microsoft 365-only deployments. |
| `MICROSOFT_CLIENT_ID` | unset | Microsoft Entra app client ID. Microsoft sign-in is hidden until this and `MICROSOFT_CLIENT_SECRET` are set. |
| `MICROSOFT_CLIENT_SECRET` | unset | Microsoft Entra app client secret for OAuth code exchange. |
| `MICROSOFT_TENANT_ID` | `organizations` | Microsoft Entra tenant ID, tenant domain, or `organizations` for Microsoft 365 work/school accounts. |
| `MICROSOFT_ALLOWED_TENANTS` | unset | Optional comma/space-separated tenant GUID allowlist. |
| `MICROSOFT_ALLOWED_DOMAINS` | unset | Optional comma/space-separated email domain allowlist such as `example.com` or `*.example.com`. |
| `MICROSOFT_SUPER_ADMIN_EMAILS` | unset | Optional comma/space-separated verified email allowlist for Microsoft users who should be super administrators. If no active super admin exists and this is unset, the first verified Microsoft user becomes super admin; if set, only a listed email can bootstrap super admin access. |
| `MICROSOFT_REDIRECT_URI` | request origin + `/api/auth/microsoft/callback` | Redirect URI registered in Microsoft Entra. Set explicitly behind a reverse proxy or split frontend/backend deployment. |
| `FRONTEND_URL` | request origin | Browser URL to redirect back to after Microsoft login. |
| `WEBHOOK_SECRET` | unset | Shared secret required by the public `/webhook` endpoint. When unset, the endpoint returns 404 and accepts no events. |
| `PARSIFAL_BIN` | `/opt/parsifal/.venv/bin/parsifal` | Path to Parsifal CLI binary (legacy alias: `HERMES_BIN`) |
| `PARSIFAL_AGENT_IMAGE` | `nousresearch/hermes-agent:latest` | Parsifal Agent base image (used only during build) (legacy alias: `HERMES_AGENT_IMAGE`) |
| `WEBUI_IMAGE` | `parsifal-web-ui-local:latest` | Web UI image (set to `ekkoye8888/parsifal-web-ui` to use pre-built) |
| `PARSIFAL_DATA_DIR` | `./hermes_data` | Parsifal runtime data directory (legacy alias: `HERMES_DATA_DIR`) |

Override variables directly from shell:

```bash
PORT=16060 docker compose up -d
```

Or create a `.env` file in the project root:

```
WEBUI_IMAGE=ekkoye8888/parsifal-web-ui
PORT=6060
AUTH_JWT_SECRET=replace-with-a-long-random-secret
AUTH_PASSWORD_LOGIN_DISABLED=true
MICROSOFT_CLIENT_ID=00000000-0000-0000-0000-000000000000
MICROSOFT_CLIENT_SECRET=replace-with-entra-client-secret
MICROSOFT_TENANT_ID=organizations
MICROSOFT_ALLOWED_TENANTS=11111111-1111-1111-1111-111111111111
MICROSOFT_ALLOWED_DOMAINS=example.com
MICROSOFT_SUPER_ADMIN_EMAILS=owner@example.com
MICROSOFT_REDIRECT_URI=https://your-app.example.com/api/auth/microsoft/callback
FRONTEND_URL=https://your-app.example.com
```

With `AUTH_PASSWORD_LOGIN_DISABLED=true`, create managed users with their verified Microsoft email address. The UI omits local password fields, and the server only allows super admins to manage roles, status, and profile bindings for those Microsoft-backed accounts.

## Data Persistence

| Path | Description |
|---|---|
| `${PARSIFAL_DATA_DIR}` (`./hermes_data`) | Parsifal runtime data (sessions, config, profiles) |
| `${PARSIFAL_DATA_DIR}/parsifal-web-ui` | Web UI data (auth token, etc.) |

- Parsifal data persists in `./hermes_data`, mapped to `/home/agent/.hermes` in the container.
- Web UI data persists in `./hermes_data/parsifal-web-ui/`, mapped to `/home/agent/.parsifal-web-ui` in the container.
- The auth token is auto-generated on first run and printed to container logs.
- Deleting the token file and restarting will generate a new one.

## Port Mapping

| Port | Description |
|---|---|
| `${PORT}` (6060) | Web UI dashboard |

No Parsifal gateway ports are exposed by this compose setup.

## Code Runtime Behavior

- Parsifal CLI binary comes from `PARSIFAL_BIN` env (`packages/server/src/services/parsifal-cli.ts`).
- If `PARSIFAL_BIN` is not provided, code falls back to `parsifal` in `PATH`.
- Profile-specific chat runs are handled through the Parsifal agent bridge. The selected/requested profile is authorized per account and passed with runtime requests; switching the frontend Parsifal Profile does not restart the bridge or clear other running tasks.
- Docker is a managed gateway runtime: Web UI checks profile gateways on startup, but it does not run a periodic gateway recovery loop.

## Common Operations

Recreate:

```bash
docker compose up -d --force-recreate
```

View auth token:

```bash
docker compose logs parsifal-webui | grep token
# or
cat ./hermes_data/parsifal-web-ui/.token
```

Stop:

```bash
docker compose down
```
