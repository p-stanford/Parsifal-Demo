import type { Context, Next } from 'koa'

const ENABLED_VALUES: Record<string, true> = {
  '1': true,
  'true': true,
  'yes': true,
  'on': true,
}
const READ_METHODS: Record<string, true> = {
  GET: true,
  HEAD: true,
  OPTIONS: true,
}

export function auditReadonlyEnabled(): boolean {
  const raw = String(
    process.env.PARSIFAL_AUDIT_READONLY ??
    process.env.HERMES_AUDIT_READONLY ??
    '',
  ).trim().toLowerCase()
  return ENABLED_VALUES[raw] === true
}

function isRead(ctx: Context): boolean {
  return READ_METHODS[ctx.method.toUpperCase()] === true
}

function pathStarts(ctx: Context, prefix: string): boolean {
  return ctx.path === prefix || ctx.path.startsWith(`${prefix}/`)
}

export function blocksAuditWrite(ctx: Context): boolean {
  if (isRead(ctx)) return false

  const exportWritePaths = [
    '/api/parsifal/cartus/billing-runs',
    '/api/parsifal/lodestar/scrub-runs',
  ]
  if (exportWritePaths.some(prefix => pathStarts(ctx, prefix))) return true

  if (pathStarts(ctx, '/api/parsifal/mcp')) return true

  return false
}

export async function auditReadonlyGuard(ctx: Context, next: Next): Promise<void> {
  if (!auditReadonlyEnabled()) {
    await next()
    return
  }

  if (blocksAuditWrite(ctx)) {
    ctx.status = 403
    ctx.body = { error: 'audit_readonly_restricted' }
    return
  }

  await next()
}
