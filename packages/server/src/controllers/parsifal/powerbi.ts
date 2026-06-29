import type { Context } from 'koa'
import { inspectPowerBiWorkspace } from '../../services/parsifal/powerbi-report-browser'

export async function listReports(ctx: Context) {
  try {
    const workspace = typeof ctx.query.workspace === 'string' ? ctx.query.workspace : undefined
    ctx.body = await inspectPowerBiWorkspace(workspace)
  } catch (err: any) {
    const code = err?.code || 'unknown'
    ctx.status = code === 'access_denied' ? 403 : 500
    ctx.body = { error: err?.message || 'Failed to inspect Power BI reports', code }
  }
}
