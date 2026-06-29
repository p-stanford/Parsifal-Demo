import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/providers'

export const providerRoutes = new Router()

providerRoutes.post('/api/parsifal/config/providers', ctrl.create)
providerRoutes.put('/api/parsifal/config/providers/:poolKey', ctrl.update)
providerRoutes.delete('/api/parsifal/config/providers/:poolKey', ctrl.remove)
