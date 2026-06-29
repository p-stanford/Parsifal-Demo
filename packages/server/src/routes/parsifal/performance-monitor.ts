import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/performance-monitor'
import { requireSuperAdmin } from '../../middleware/user-auth'

export const performanceMonitorRoutes = new Router()

performanceMonitorRoutes.get('/api/parsifal/performance/runtime', requireSuperAdmin, ctrl.runtime)
