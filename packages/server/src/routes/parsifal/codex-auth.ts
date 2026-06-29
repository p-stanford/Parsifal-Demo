import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/codex-auth'

export const codexAuthRoutes = new Router()

codexAuthRoutes.post('/api/parsifal/auth/codex/start', ctrl.start)
codexAuthRoutes.get('/api/parsifal/auth/codex/poll/:sessionId', ctrl.poll)
codexAuthRoutes.get('/api/parsifal/auth/codex/status', ctrl.status)
