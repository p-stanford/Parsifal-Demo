import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/xai-auth'

export const xaiAuthRoutes = new Router()

xaiAuthRoutes.post('/api/parsifal/auth/xai/start', ctrl.start)
xaiAuthRoutes.get('/api/parsifal/auth/xai/poll/:sessionId', ctrl.poll)
xaiAuthRoutes.get('/api/parsifal/auth/xai/status', ctrl.status)
