import { existsSync } from 'fs'
import { join, resolve } from 'path'
import { homedir } from 'os'

/**
 * Web UI environment variables.
 *
 * Server/listen:
 * - PORT: Web UI listen port. Default: 8648.
 * - BIND_HOST: Web UI bind host. Default: 0.0.0.0.
 * - CORS_ORIGINS: Comma/space-separated cross-origin allowlist. Default: same host only.
 *
 * - PARSIFAL_WEB_UI_HOME: Web UI data home for auth token, credentials, logs, DB, and default uploads.
 *   (legacy alias: HERMES_WEB_UI_HOME)
 * - PARSIFAL_WEBUI_STATE_DIR: Compatibility alias for PARSIFAL_WEB_UI_HOME.
 *   (legacy alias: HERMES_WEBUI_STATE_DIR)
 *   Default: join(homedir(), '.parsifal-web-ui').
 * - UPLOAD_DIR: Upload directory override. Default: join(PARSIFAL_WEB_UI_HOME, 'upload').
 * - dataDir: Development-only internal Web UI runtime data directory.
 *
 * Auth:
 * - AUTH_TOKEN: Explicit bearer token. If unset, Web UI stores an auto-generated token under PARSIFAL_WEB_UI_HOME.
 *
 * Runtime behavior:
 * - PROFILE: Initial Parsifal profile name. Default: default.
 * - PARSIFAL_GATEWAY_URL / GATEWAY_URL: Explicit Parsifal gateway upstream URL for proxy routes.
 *   (legacy alias: HERMES_GATEWAY_URL)
 * - GATEWAY_HOST: Default Parsifal gateway upstream host. Default: 127.0.0.1.
 * - GATEWAY_PORT: Default Parsifal gateway upstream port. Default: 8642.
 * - PARSIFAL_WEB_UI_MANAGED_GATEWAY: Web UI-managed Parsifal gateway handling. Enabled by default; set 0/false/off to use CLI start.
 *   (legacy alias: HERMES_WEB_UI_MANAGED_GATEWAY)
 * - PARSIFAL_WEB_UI_STOP_GATEWAYS_ON_SHUTDOWN: Whether Web UI shutdown also stops managed gateways.
 *   (legacy alias: HERMES_WEB_UI_STOP_GATEWAYS_ON_SHUTDOWN)
 * - PARSIFAL_WEB_UI_DISABLE_MCP_AUTOINJECT: Disable Parsifal Studio MCP config injection.
 *   (legacy alias: HERMES_WEB_UI_DISABLE_MCP_AUTOINJECT)
 * - PARSIFAL_WEB_UI_ALLOW_TRANSIENT_MCP_AUTOINJECT: Allow MCP injection when PARSIFAL_WEB_UI_HOME is under a temp dir.
 *   (legacy alias: HERMES_WEB_UI_ALLOW_TRANSIENT_MCP_AUTOINJECT)
 * - PARSIFAL_LAN_DISCOVERY_ENABLED: Set false/0/off to disable UDP LAN discovery responder.
 *   (legacy alias: HERMES_LAN_DISCOVERY_ENABLED)
 * - PARSIFAL_LAN_DISCOVERY_HTTP_PORTS: HTTP ports to probe during UDP discovery scans. Default: 8648,8748 plus current PORT.
 *   (legacy alias: HERMES_LAN_DISCOVERY_HTTP_PORTS)
 * - WORKSPACE_BASE: Base directory for workspace browsing. Default: current user's home directory.
 *
 * Limits/logging:
 * - MAX_DOWNLOAD_SIZE: Max file download size. Default: 200MB.
 * - MAX_EDIT_SIZE: Max editable file size. Default: 10MB.
 * - LOG_LEVEL: Server log level. Default: info.
 * - BRIDGE_LOG_LEVEL: Bridge log level. Default: LOG_LEVEL or info.
 */

export function getListenHost(env: Record<string, string | undefined> = process.env): string {
  const host = env.BIND_HOST?.trim()
  return host || '0.0.0.0'
}

export function getWebUiHome(env: Record<string, string | undefined> = process.env): string {
  const appHome = (env.PARSIFAL_WEB_UI_HOME ?? env.HERMES_WEB_UI_HOME)?.trim() || (env.PARSIFAL_WEBUI_STATE_DIR ?? env.HERMES_WEBUI_STATE_DIR)?.trim()
  return appHome ? resolve(appHome) : join(homedir(), '.parsifal-web-ui')
}

export function shouldCreateWebUiDataDir(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== 'production'
}

export function getCorsOrigins(env: Record<string, string | undefined> = process.env): string {
  return env.CORS_ORIGINS?.trim() || ''
}
const CARTUS_BASE_DIR = 'C:/Users/RZHOU/Desktop/Cartus Billing proj/Native DotNet Version'
const LODESTAR_BASE_DIR = 'C:/Users/RZHOU/Desktop/Lodestar Tool/Native DotNet Version'

function firstExisting(paths: string[]): string {
  return paths.find(p => existsSync(p)) || paths[0] || ''
}

export function getCartusNativeExe(env: Record<string, string | undefined> = process.env): string {
  if (env.CARTUS_NATIVE_EXE?.trim()) return resolve(env.CARTUS_NATIVE_EXE.trim())
  return firstExisting([
    resolve(join(CARTUS_BASE_DIR, 'bin/Release/net8.0-windows/Cartus Billing Native.exe')),
    resolve(join(CARTUS_BASE_DIR, 'bin/Debug/net8.0-windows/Cartus Billing Native.exe')),
  ])
}

export function getLodestarNativeExe(env: Record<string, string | undefined> = process.env): string {
  if (env.LODESTAR_NATIVE_EXE?.trim()) return resolve(env.LODESTAR_NATIVE_EXE.trim())
  return firstExisting([
    resolve(join(LODESTAR_BASE_DIR, 'bin/Release/net8.0-windows/Lodestar Scrub Native.exe')),
    resolve(join(LODESTAR_BASE_DIR, 'bin/Debug/net8.0-windows/Lodestar Scrub Native.exe')),
  ])
}

export function getCartusAllowedEmails(env: Record<string, string | undefined> = process.env): string {
  return env.CARTUS_ALLOWED_EMAILS?.trim() || ''
}

export function getLodestarAllowedEmails(env: Record<string, string | undefined> = process.env): string {
  return env.LODESTAR_ALLOWED_EMAILS?.trim() || ''
}


const appHome = getWebUiHome()

export const config = {
  port: parseInt(process.env.PORT || '8648', 10),
  // Default to IPv4 for stable WSL/Windows browser access. Use BIND_HOST=:: explicitly for IPv6.
  host: getListenHost(),
  appHome,
  uploadDir: process.env.UPLOAD_DIR || join(appHome, 'upload'),
  dataDir: resolve(__dirname, '..', 'data'),
  corsOrigins: getCorsOrigins(),
}
