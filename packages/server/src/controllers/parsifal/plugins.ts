import { listParsifalPlugins } from '../../services/parsifal/plugins'

export async function list(ctx: any) {
  try {
    ctx.body = await listParsifalPlugins(ctx.state?.profile?.name)
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message || 'Failed to discover Parsifal plugins' }
  }
}
