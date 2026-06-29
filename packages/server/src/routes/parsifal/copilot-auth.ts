import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/copilot-auth'

export const copilotAuthRoutes = new Router()

copilotAuthRoutes.post('/api/parsifal/auth/copilot/start', ctrl.start)
copilotAuthRoutes.get('/api/parsifal/auth/copilot/poll/:sessionId', ctrl.poll)
copilotAuthRoutes.get('/api/parsifal/auth/copilot/check-token', ctrl.checkToken)
copilotAuthRoutes.post('/api/parsifal/auth/copilot/enable', ctrl.enable)
copilotAuthRoutes.post('/api/parsifal/auth/copilot/disable', ctrl.disable)
