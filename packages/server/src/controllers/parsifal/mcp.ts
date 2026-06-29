import type { Context } from 'koa'
import { demoModeEnabled } from '../../demo-mode'
import { bridgeMcpAction } from '../../services/parsifal/mcp'
import type {
  McpActionResponse,
  McpListResponse,
  McpServerEntry,
  McpToolsListResponse,
} from '../../services/parsifal/mcp-types'

const bundledParsifalMcpCommands = new Set([
  'parsifal-lan-peer-mcp',
  'parsifal-devices-mcp',
  'parsifal-web-ui-mcp',
  'parsifal-studio-mcp',
])

function getProfile(ctx: Context): string | undefined {
  return (ctx.state as any)?.profile?.name || undefined
}

function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function normalizeCommandName(command: unknown): string {
  return String(command || '')
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.toLowerCase() || ''
}

function isBuiltInParsifalMcpServerName(name: unknown): boolean {
  const normalized = String(name || '').trim().toLowerCase()
  return normalized === 'parsifal-studio' || normalized.startsWith('parsifal-studio-')
}

function isBuiltInParsifalMcpServer(server: McpServerEntry | Record<string, any>): boolean {
  const record = server as Record<string, any>
  if (!isRecord(record)) return false
  if (isBuiltInParsifalMcpServerName(record.name)) return true

  const rawConfig = isRecord(record.raw_config) ? record.raw_config : record
  const commandName = normalizeCommandName(rawConfig.command)
  if (bundledParsifalMcpCommands.has(commandName)) return true

  const args = Array.isArray(rawConfig.args) ? rawConfig.args : []
  if (args.some((arg: unknown) => String(arg || '').toLowerCase().includes('parsifal-web-ui-mcp.mjs'))) {
    return true
  }

  const env = isRecord(rawConfig.env) ? rawConfig.env : {}
  if (String((env.PARSIFAL_WEB_UI_MANAGED_MCP ?? env.HERMES_WEB_UI_MANAGED_MCP) || '').trim() === '1') return true
  return String((env.PARSIFAL_MCP_SERVER_NAME ?? env.HERMES_MCP_SERVER_NAME) || '').trim().toLowerCase().includes('parsifal-studio')
}

function filterMcpListForDemo(response: McpActionResponse): McpActionResponse {
  const record = response as Record<string, any>
  if (!demoModeEnabled() || !isRecord(record) || !Array.isArray(record.servers)) return response
  const servers = record.servers.filter((server: McpServerEntry) => !isBuiltInParsifalMcpServer(server))
  const totalTools = servers.reduce((total: number, server: McpServerEntry) => {
    const registered = Number((server as any).tools_registered ?? server.tools ?? 0)
    return total + (Number.isFinite(registered) ? registered : 0)
  }, 0)
  return { ...(record as McpListResponse), servers, total_tools: totalTools }
}

function filterMcpToolsForDemo(response: McpActionResponse): McpActionResponse {
  const record = response as Record<string, any>
  if (!demoModeEnabled() || !isRecord(record) || !Array.isArray(record.results)) return response
  const results = record.results.filter((result: { server?: string }) => !isBuiltInParsifalMcpServerName(result.server))
  return { ...(record as McpToolsListResponse), results }
}

/** Validate server name: non-empty, no control chars, no path separators */
function isValidServerName(name: string): boolean {
  if (!name || name.trim().length === 0) return false
  if (name.length > 128) return false
  // Reject path separators and control characters
  if (/[/\\\x00-\x1f]/.test(name)) return false
  return true
}

export async function listServers(ctx: Context) {
  try {
    const result = await bridgeMcpAction('mcp_list', {}, getProfile(ctx))
    ctx.body = filterMcpListForDemo(result)
  } catch (err: any) {
    ctx.status = 503
    ctx.body = { error: err.message || 'MCP bridge not available' }
  }
}

export async function addServer(ctx: Context) {
  try {
    const { name, config } = (ctx.request.body || {}) as Record<string, unknown>
    if (typeof name !== 'string' || !isValidServerName(name)) {
      ctx.status = 400
      ctx.body = { error: 'Valid server name is required' }
      return
    }
    if (!config || typeof config !== 'object') {
      ctx.status = 400
      ctx.body = { error: 'config object is required' }
      return
    }
    ctx.body = await bridgeMcpAction('mcp_server_add', { name: name.trim(), config }, getProfile(ctx))
  } catch (err: any) {
    ctx.status = 503
    ctx.body = { error: err.message || 'Failed to add MCP server' }
  }
}

export async function updateServer(ctx: Context) {
  try {
    const name = ctx.params.name as string
    const { config } = (ctx.request.body || {}) as Record<string, unknown>
    if (!name || !isValidServerName(name)) {
      ctx.status = 400
      ctx.body = { error: 'Valid server name is required' }
      return
    }
    if (!config || typeof config !== 'object') {
      ctx.status = 400
      ctx.body = { error: 'config object is required' }
      return
    }
    ctx.body = await bridgeMcpAction('mcp_server_update', { name, config }, getProfile(ctx))
  } catch (err: any) {
    ctx.status = 503
    ctx.body = { error: err.message || 'Failed to update MCP server' }
  }
}

export async function removeServer(ctx: Context) {
  try {
    const name = ctx.params.name as string
    if (!name || !isValidServerName(name)) {
      ctx.status = 400
      ctx.body = { error: 'Valid server name is required' }
      return
    }
    ctx.body = await bridgeMcpAction('mcp_server_remove', { name }, getProfile(ctx))
  } catch (err: any) {
    ctx.status = 503
    ctx.body = { error: err.message || 'Failed to remove MCP server' }
  }
}

export async function testServer(ctx: Context) {
  try {
    const name = ctx.params.name as string
    if (!name || !isValidServerName(name)) {
      ctx.status = 400
      ctx.body = { error: 'Valid server name is required' }
      return
    }
    ctx.body = await bridgeMcpAction('mcp_server_test', { name }, getProfile(ctx))
  } catch (err: any) {
    ctx.status = 503
    ctx.body = { error: err.message || 'Failed to test MCP server' }
  }
}

export async function listTools(ctx: Context) {
  try {
    const server = ctx.query.server as string | undefined
    const raw = ctx.query.raw === '1' || ctx.query.raw === 'true'
    const payload: Record<string, any> = {}
    if (server) payload.server = server
    if (raw) payload.raw = true
    const result = await bridgeMcpAction('mcp_tools_list', payload, getProfile(ctx))
    ctx.body = filterMcpToolsForDemo(result)
  } catch (err: any) {
    ctx.status = 503
    ctx.body = { error: err.message || 'MCP bridge not available' }
  }
}

export async function reloadMcp(ctx: Context) {
  try {
    const server = ctx.query.server as string | undefined
    const payload = server ? { server } : {}
    ctx.body = await bridgeMcpAction('mcp_reload', payload, getProfile(ctx))
  } catch (err: any) {
    ctx.status = 503
    ctx.body = { error: err.message || 'Failed to reload MCP' }
  }
}
