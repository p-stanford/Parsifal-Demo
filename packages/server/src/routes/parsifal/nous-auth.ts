import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/nous-auth'

export const nousAuthRoutes = new Router()

nousAuthRoutes.post('/api/parsifal/auth/nous/start', ctrl.start)
nousAuthRoutes.get('/api/parsifal/auth/nous/poll/:sessionId', ctrl.poll)
nousAuthRoutes.get('/api/parsifal/auth/nous/status', ctrl.status)
