import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/logs'

export const logRoutes = new Router()

logRoutes.get('/api/parsifal/logs', ctrl.list)
logRoutes.get('/api/parsifal/logs/:name', ctrl.read)
