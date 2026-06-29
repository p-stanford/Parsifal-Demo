import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/models'

export const modelRoutes = new Router()

modelRoutes.get('/api/parsifal/available-models', ctrl.getAvailable)
modelRoutes.post('/api/parsifal/provider-models', ctrl.fetchProviderModelList)
modelRoutes.post('/api/parsifal/provider-models/cache/refresh', ctrl.refreshProviderModelCatalogCache)
modelRoutes.get('/api/parsifal/config/models', ctrl.getConfigModels)
modelRoutes.put('/api/parsifal/config/model', ctrl.setConfigModel)
modelRoutes.put('/api/parsifal/model-alias', ctrl.setModelAlias)
modelRoutes.put('/api/parsifal/model-visibility', ctrl.setModelVisibility)
modelRoutes.put('/api/parsifal/custom-model', ctrl.addCustomModel)
modelRoutes.delete('/api/parsifal/custom-model', ctrl.removeCustomModel)

// Model context routes
modelRoutes.get('/api/parsifal/model-context', ctrl.getModelContext)
modelRoutes.get('/api/parsifal/model-context/:provider/:model', ctrl.getModelContext)
modelRoutes.put('/api/parsifal/model-context/:provider/:model', ctrl.updateModelContext)
modelRoutes.put('/api/parsifal/model-context', ctrl.updateModelContext)
