import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/config'

export const configRoutes = new Router()

configRoutes.get('/api/parsifal/config', ctrl.getConfig)
configRoutes.put('/api/parsifal/config', ctrl.updateConfig)
configRoutes.get('/api/parsifal/config/auxiliary-models', ctrl.getAuxiliaryModels)
configRoutes.put('/api/parsifal/config/auxiliary-models', ctrl.updateAuxiliaryModels)
configRoutes.put('/api/parsifal/config/credentials', ctrl.updateCredentials)
