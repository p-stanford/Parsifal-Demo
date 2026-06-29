import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/profiles'
import { requireSuperAdmin } from '../../middleware/user-auth'

export const profileRoutes = new Router()

profileRoutes.get('/api/parsifal/profiles', ctrl.list)
profileRoutes.post('/api/parsifal/profiles', requireSuperAdmin, ctrl.create)
profileRoutes.get('/api/parsifal/profiles/runtime-statuses', ctrl.runtimeStatuses)
profileRoutes.get('/api/parsifal/profiles/:name/runtime-status', ctrl.runtimeStatus)
profileRoutes.post('/api/parsifal/profiles/:name/restart', requireSuperAdmin, ctrl.restartProfileRuntime)
profileRoutes.post('/api/parsifal/profiles/:name/gateway/restart', requireSuperAdmin, ctrl.restartGatewayForProfile)
profileRoutes.put('/api/parsifal/profiles/:name/avatar', ctrl.updateAvatar)
profileRoutes.delete('/api/parsifal/profiles/:name/avatar', ctrl.deleteAvatar)
profileRoutes.get('/api/parsifal/profiles/:name', ctrl.get)
profileRoutes.delete('/api/parsifal/profiles/:name', requireSuperAdmin, ctrl.remove)
profileRoutes.post('/api/parsifal/profiles/:name/rename', requireSuperAdmin, ctrl.rename)
profileRoutes.put('/api/parsifal/profiles/active', requireSuperAdmin, ctrl.switchProfile)
profileRoutes.post('/api/parsifal/profiles/:name/export', requireSuperAdmin, ctrl.exportProfile)
profileRoutes.post('/api/parsifal/profiles/import', requireSuperAdmin, ctrl.importProfile)
