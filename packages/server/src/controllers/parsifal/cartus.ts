import type { Context } from 'koa'
import { assertToolAllowed } from '../../services/parsifal/tool-access'
import { ensureDemoAccountWorkspace } from '../../services/demo-workspace'
import { runCartusBilling, listCartusRunDirs, inspectCartus, previewCartus } from '../../services/parsifal/cartus-billing'

function requestBody(ctx: Context): Record<string, unknown> {
  return ctx.request?.body as Record<string, unknown> || {}
}

function optionalString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  return undefined
}

function optionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  return undefined
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return undefined
}

function errorStatus(message: string): number {
  return /Invalid month|Demo workspace|reportPath is outside/i.test(message) ? 400 : 500
}

/**
 * Run a Cartus billing headless export for the given month.
 * Returns the engine manifest, output directory, and produced files.
 */
export async function createBillingRun(ctx: Context) {
  if (!assertToolAllowed(ctx, 'cartus')) return

  const user = ctx.state.user
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'Authentication required' }
    return
  }

  const body = requestBody(ctx)
  const month = optionalString(body.month)
  if (!month) {
    ctx.status = 400
    ctx.body = { error: 'month is required' }
    return
  }

  try {
    const result = await runCartusBilling({
      user,
      month,
      invoice: optionalString(body.invoice),
      noCredits: optionalBoolean(body.noCredits),
    })

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Cartus billing run failed', details: result.raw.stderr || result.raw.stdout, outputDir: result.outputDir }
      return
    }

    ctx.body = result
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Cartus billing run failed'
    ctx.status = errorStatus(message)
    ctx.body = { error: message }
  }
}

/**
 * Inspect classified Cartus billing rows for a month without exporting.
 */
export async function queryBookings(ctx: Context) {
  if (!assertToolAllowed(ctx, 'cartus')) return

  const user = ctx.state.user
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'Authentication required' }
    return
  }

  const body = requestBody(ctx)
  const month = optionalString(body.month)
  if (!month) {
    ctx.status = 400
    ctx.body = { error: 'month is required' }
    return
  }

  try {
    const result = await inspectCartus({
      user,
      month,
      status: optionalString(body.status),
      company: optionalString(body.company),
      flag: body.flag === 'duplicates' || body.flag === 'reassigned' || body.flag === 'credits' || body.flag === 'missing'
        ? body.flag
        : undefined,
      limit: optionalNumber(body.limit),
    })

    if (result.ok !== true) {
      ctx.status = 500
      ctx.body = { error: 'Cartus inspect failed', details: result }
      return
    }

    ctx.body = result
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Cartus inspect failed'
    ctx.status = errorStatus(message)
    ctx.body = { error: message }
  }
}

/**
 * Preview the Cartus fee tally for a month with optional entity exclusions.
 */
export async function previewFees(ctx: Context) {
  if (!assertToolAllowed(ctx, 'cartus')) return

  const user = ctx.state.user
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'Authentication required' }
    return
  }

  const body = requestBody(ctx)
  const month = optionalString(body.month)
  if (!month) {
    ctx.status = 400
    ctx.body = { error: 'month is required' }
    return
  }

  try {
    const result = await previewCartus({
      user,
      month,
      exclude: Array.isArray(body.exclude) ? body.exclude.filter((x): x is string => typeof x === 'string') : optionalString(body.exclude),
      noCredits: optionalBoolean(body.noCredits),
    })

    if (result.ok !== true) {
      ctx.status = 500
      ctx.body = { error: 'Cartus preview failed', details: result }
      return
    }

    ctx.body = result
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Cartus preview failed'
    ctx.status = errorStatus(message)
    ctx.body = { error: message }
  }
}

/**
 * List this user's prior Cartus billing run directories.
 */
export async function listBillingRuns(ctx: Context) {
  if (!assertToolAllowed(ctx, 'cartus')) return

  const workspace = ensureDemoAccountWorkspace(ctx.state.user)
  if (!workspace) {
    ctx.status = 500
    ctx.body = { error: 'Demo workspace is not available.' }
    return
  }

  ctx.body = { runs: listCartusRunDirs(workspace) }
}
