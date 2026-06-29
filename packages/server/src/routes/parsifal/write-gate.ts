import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/write-gate'
import { requireSuperAdmin } from '../../middleware/user-auth'

export const writeGateRoutes = new Router()

writeGateRoutes.get('/api/parsifal/write-gate/pending', ctrl.list)
writeGateRoutes.get('/api/parsifal/write-gate/pending/:subsystem/:id/diff', ctrl.diff)
writeGateRoutes.post('/api/parsifal/write-gate/pending/:subsystem/:id/approve', requireSuperAdmin, ctrl.approve)
writeGateRoutes.post('/api/parsifal/write-gate/pending/:subsystem/:id/reject', requireSuperAdmin, ctrl.reject)
