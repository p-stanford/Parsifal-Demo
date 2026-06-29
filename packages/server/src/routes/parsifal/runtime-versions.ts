import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/runtime-versions'
import { requireSuperAdmin } from '../../middleware/user-auth'

export const runtimeVersionRoutes = new Router()

runtimeVersionRoutes.get('/api/parsifal/runtime-versions', requireSuperAdmin, ctrl.status)
runtimeVersionRoutes.get('/api/parsifal/runtime-versions/jobs', requireSuperAdmin, ctrl.jobs)
runtimeVersionRoutes.get('/api/parsifal/runtime-versions/jobs/:id', requireSuperAdmin, ctrl.job)
runtimeVersionRoutes.post('/api/parsifal/runtime-versions/active-runtime', requireSuperAdmin, ctrl.activateRuntime)
runtimeVersionRoutes.post('/api/parsifal/runtime-versions/active-webui', requireSuperAdmin, ctrl.activateWebUi)
runtimeVersionRoutes.post('/api/parsifal/runtime-versions/runtime/download', requireSuperAdmin, ctrl.downloadRuntime)
runtimeVersionRoutes.post('/api/parsifal/runtime-versions/webui/download', requireSuperAdmin, ctrl.downloadWebUi)
runtimeVersionRoutes.delete('/api/parsifal/runtime-versions/runtime/:version', requireSuperAdmin, ctrl.deleteRuntime)
runtimeVersionRoutes.delete('/api/parsifal/runtime-versions/webui/:version', requireSuperAdmin, ctrl.deleteWebUi)
