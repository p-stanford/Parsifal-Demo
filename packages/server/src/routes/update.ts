import Router from '@koa/router'
import * as ctrl from '../controllers/update'
import { requireSuperAdmin } from '../middleware/user-auth'

export const updateRoutes = new Router()

updateRoutes.post('/api/parsifal/update', ctrl.handleUpdate)
updateRoutes.get('/api/parsifal/update/preview', requireSuperAdmin, ctrl.previewStatus)
updateRoutes.get('/api/parsifal/update/preview/tags', requireSuperAdmin, ctrl.previewTags)
updateRoutes.post('/api/parsifal/update/preview/prepare', requireSuperAdmin, ctrl.preparePreview)
updateRoutes.post('/api/parsifal/update/preview/install', requireSuperAdmin, ctrl.installPreview)
updateRoutes.post('/api/parsifal/update/preview/start', requireSuperAdmin, ctrl.startPreview)
updateRoutes.post('/api/parsifal/update/preview/stop', requireSuperAdmin, ctrl.stopPreview)
