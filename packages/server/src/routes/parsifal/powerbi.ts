import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/powerbi'

export const powerBiRoutes = new Router()

powerBiRoutes.get('/api/parsifal/powerbi/reports', ctrl.listReports)
