import type { Context } from 'koa'
import type { AuthenticatedUser } from '../../middleware/user-auth'

export type ToolKind = 'cartus' | 'lodestar'

function parseEmailAllowlist(raw: string | undefined): string[] | null {
  if (raw === undefined || raw === null) return null
  const trimmed = raw.trim()
  if (trimmed.length === 0) return []
  return trimmed.split(/[,\s]+/).map(email => email.trim().toLowerCase()).filter(Boolean)
}

function isAllowed(user: AuthenticatedUser | undefined, kind: ToolKind): boolean {
  if (!user) return false
  if (user.role === 'super_admin') return true

  const raw = kind === 'cartus' ? process.env.CARTUS_ALLOWED_EMAILS : process.env.LODESTAR_ALLOWED_EMAILS
  const allowlist = parseEmailAllowlist(raw)
  if (allowlist === null) return true // unset -> any authenticated user
  if (allowlist.length === 0) return true // explicitly empty -> any authenticated user
  return allowlist.includes(user.username.trim().toLowerCase())
}

export function assertToolAllowed(ctx: Context, kind: ToolKind): boolean {
  if (isAllowed(ctx.state?.user, kind)) return true

  ctx.status = 403
  ctx.body = {
    error: `Access to ${kind === 'cartus' ? 'Cartus billing' : 'Lodestar scrub'} tool is not allowed for this user.`,
  }
  return false
}
