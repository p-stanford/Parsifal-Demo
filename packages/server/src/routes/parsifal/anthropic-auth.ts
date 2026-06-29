import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/anthropic-auth'

export const anthropicAuthRoutes = new Router()

anthropicAuthRoutes.post('/api/parsifal/auth/anthropic/start', ctrl.start)
anthropicAuthRoutes.post('/api/parsifal/auth/anthropic/submit/:sessionId', ctrl.submit)
anthropicAuthRoutes.get('/api/parsifal/auth/anthropic/status', ctrl.status)
