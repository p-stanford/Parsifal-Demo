import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/jobs'

export const jobRoutes = new Router()

jobRoutes.get('/api/parsifal/jobs', ctrl.list)
jobRoutes.get('/api/parsifal/jobs/:id', ctrl.get)
jobRoutes.post('/api/parsifal/jobs', ctrl.create)
jobRoutes.patch('/api/parsifal/jobs/:id', ctrl.update)
jobRoutes.delete('/api/parsifal/jobs/:id', ctrl.remove)
jobRoutes.post('/api/parsifal/jobs/:id/pause', ctrl.pause)
jobRoutes.post('/api/parsifal/jobs/:id/resume', ctrl.resume)
jobRoutes.post('/api/parsifal/jobs/:id/run', ctrl.run)
