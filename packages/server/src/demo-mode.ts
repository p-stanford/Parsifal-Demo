import type { Context, Next } from 'koa'

const disabledValues = new Set(['0', 'false', 'no', 'off'])
const readMethods = new Set(['GET', 'HEAD', 'OPTIONS'])

export function demoModeEnabled(): boolean {
  const raw = String(
    process.env.PARSIFAL_DEMO_MODE ??
    process.env.VITE_PARSIFAL_DEMO_MODE ??
    process.env.HERMES_DEMO_MODE ??
    '1',
  ).trim().toLowerCase()
  return !disabledValues.has(raw)
}

function isRead(ctx: Context): boolean {
  return readMethods.has(ctx.method.toUpperCase())
}

function pathStarts(ctx: Context, prefix: string): boolean {
  return ctx.path === prefix || ctx.path.startsWith(`${prefix}/`)
}

function blocksAllAccess(ctx: Context): boolean {
  if (/^\/api\/parsifal\/sessions\/[^/]+\/usage$/.test(ctx.path)) return true
  if (pathStarts(ctx, '/api/parsifal/workspace/folders')) return true
  return [
    '/api/coding-agents',
    '/api/devices',
    '/api/claude-code-proxy',
    '/api/codex-proxy',
    '/api/parsifal/runtime-versions',
    '/api/parsifal/performance',
    '/api/parsifal/logs',
    '/api/parsifal/usage',
    '/api/parsifal/memory',
    '/api/parsifal/sessions/usage',
    '/api/parsifal/skills/usage',
    '/api/parsifal/terminal',
    '/api/parsifal/update',
    '/api/parsifal/config/providers',
    '/api/parsifal/provider-models',
    '/api/parsifal/available-models',
    '/api/parsifal/config/models',
    '/api/parsifal/model-alias',
    '/api/parsifal/model-visibility',
    '/api/parsifal/custom-model',
    '/api/parsifal/auth/codex',
    '/api/parsifal/auth/copilot',
    '/api/parsifal/auth/anthropic',
    '/api/parsifal/auth/gemini',
    '/api/parsifal/auth/nous',
    '/api/parsifal/auth/xai',
  ].some(prefix => pathStarts(ctx, prefix))
}

function blocksWrites(ctx: Context): boolean {
  if (isRead(ctx)) return false
  if (pathStarts(ctx, '/api/parsifal/mcp')) return true
  if (ctx.path === '/api/parsifal/config') return true
  if (pathStarts(ctx, '/api/parsifal/config/credentials')) return true
  if (pathStarts(ctx, '/api/parsifal/config/auxiliary-models')) return true
  if (pathStarts(ctx, '/api/parsifal/model-context')) return true
  if (pathStarts(ctx, '/api/parsifal/sessions/usage')) return true
  if (/^\/api\/parsifal\/sessions\/[^/]+\/usage$/.test(ctx.path)) return true
  if (/^\/api\/parsifal\/sessions\/[^/]+\/workspace$/.test(ctx.path)) return true
  if (/^\/api\/parsifal\/sessions\/[^/]+\/model$/.test(ctx.path)) return true
  if (pathStarts(ctx, '/api/parsifal/profiles')) return true
  if (ctx.path === '/api/auth/setup') return true
  if (ctx.path === '/api/auth/change-password') return true
  if (ctx.path === '/api/auth/change-username') return true
  if (ctx.path === '/api/auth/password') return true
  if (pathStarts(ctx, '/api/auth/users')) return true
  if (pathStarts(ctx, '/api/auth/locked-ips')) return true
  return false
}

export async function demoModeGuard(ctx: Context, next: Next): Promise<void> {
  if (!demoModeEnabled()) {
    await next()
    return
  }

  if (blocksAllAccess(ctx) || blocksWrites(ctx)) {
    ctx.status = 403
    ctx.body = { error: 'demo_mode_restricted' }
    return
  }

  await next()
}
