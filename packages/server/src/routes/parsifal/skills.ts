import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/skills'

export const skillRoutes = new Router()

skillRoutes.get('/api/parsifal/skills', ctrl.list)
skillRoutes.get('/api/parsifal/skills/usage/stats', ctrl.usageStats)
skillRoutes.get('/api/parsifal/skills/external-dirs', ctrl.listExternalDirs)
skillRoutes.put('/api/parsifal/skills/external-dirs', ctrl.updateExternalDirs)
skillRoutes.put('/api/parsifal/skills/toggle', ctrl.toggle)
skillRoutes.put('/api/parsifal/skills/pin', ctrl.pin_)
skillRoutes.post('/api/parsifal/skills/import', ctrl.importSkill)
skillRoutes.delete('/api/parsifal/skills/:category/:skill', ctrl.deleteSkill)
skillRoutes.get('/api/parsifal/skills/:category/:skill/files', ctrl.listFiles)
skillRoutes.get('/api/parsifal/skills/{*path}', ctrl.readFile_)
