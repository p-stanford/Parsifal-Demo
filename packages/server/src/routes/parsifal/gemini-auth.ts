import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/gemini-auth'

export const geminiAuthRoutes = new Router()

geminiAuthRoutes.post('/api/parsifal/auth/gemini/start', ctrl.start)
geminiAuthRoutes.get('/api/parsifal/auth/gemini/poll/:sessionId', ctrl.poll)
geminiAuthRoutes.get('/api/parsifal/auth/gemini/status', ctrl.status)
