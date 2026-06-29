import type { Context } from 'koa'
import { assertToolAllowed } from '../../services/parsifal/tool-access'
import { ensureDemoAccountWorkspace } from '../../services/demo-workspace'
import { runLodestarScrub, listLodestarRunDirs, analyzeLodestar } from '../../services/parsifal/lodestar-scrub'

function requestBody(ctx: Context): Record<string, unknown> {
  return ctx.request?.body as Record<string, unknown> || {}
}

function optionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  return undefined
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return undefined
}

/**
 * Run a Lodestar scrub on the given report workbook.
 * The reportPath must reside within the user's demo workspace.
 */
export async function createScrubRun(ctx: Context) {
  if (!assertToolAllowed(ctx, 'lodestar')) return

  const user = ctx.state.user
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'Authentication required' }
    return
  }

  const body = requestBody(ctx)
  const reportPath = typeof body.reportPath === 'string' ? body.reportPath.trim() : ''
  if (!reportPath) {
    ctx.status = 400
    ctx.body = { error: 'reportPath is required' }
    return
  }

  try {
    const result = await runLodestarScrub({
      user,
      reportPath,
      drafts: optionalBoolean(body.drafts),
    })

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Lodestar scrub run failed', details: result.raw.stderr || result.raw.stdout, outputDir: result.outputDir }
      return
    }

    ctx.body = result
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Lodestar scrub run failed'
    const isValidation = /reportPath is outside|Demo workspace/i.test(message)
    ctx.status = isValidation ? 400 : 500
    ctx.body = { error: message }
  }
}

/**
 * Analyze a Lodestar report and return flagged rows without writing files.
 */
export async function analyzeReport(ctx: Context) {
  if (!assertToolAllowed(ctx, 'lodestar')) return

  const user = ctx.state.user
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'Authentication required' }
    return
  }

  const body = requestBody(ctx)
  const reportPath = typeof body.reportPath === 'string' ? body.reportPath.trim() : ''
  if (!reportPath) {
    ctx.status = 400
    ctx.body = { error: 'reportPath is required' }
    return
  }

  try {
    const result = await analyzeLodestar({
      user,
      reportPath,
      graceDays: optionalNumber(body.graceDays),
      maxFutureDays: optionalNumber(body.maxFutureDays),
      exclude: Array.isArray(body.exclude) ? body.exclude.filter((x): x is string => typeof x === 'string') : (typeof body.exclude === 'string' ? body.exclude : undefined),
      limit: optionalNumber(body.limit),
    })

    if (result.ok !== true) {
      ctx.status = 500
      ctx.body = { error: 'Lodestar analyze failed', details: result }
      return
    }

    ctx.body = result
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Lodestar analyze failed'
    const isValidation = /reportPath is outside|Demo workspace/i.test(message)
    ctx.status = isValidation ? 400 : 500
    ctx.body = { error: message }
  }
}

/**
 * List this user's prior Lodestar scrub run directories.
 */
export async function listScrubRuns(ctx: Context) {
  if (!assertToolAllowed(ctx, 'lodestar')) return

  const workspace = ensureDemoAccountWorkspace(ctx.state.user)
  if (!workspace) {
    ctx.status = 500
    ctx.body = { error: 'Demo workspace is not available.' }
    return
  }

  ctx.body = { runs: listLodestarRunDirs(workspace) }
}
