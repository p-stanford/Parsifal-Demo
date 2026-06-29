import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/memory'

export const memoryRoutes = new Router()

memoryRoutes.get('/api/parsifal/memory', ctrl.get)
memoryRoutes.post('/api/parsifal/memory', ctrl.save)
