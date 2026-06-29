import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/plugins'

export const pluginRoutes = new Router()

pluginRoutes.get('/api/parsifal/plugins', ctrl.list)
