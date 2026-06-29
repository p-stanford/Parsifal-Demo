import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/stt'

export const sttProtectedRoutes = new Router()

sttProtectedRoutes.get('/api/parsifal/stt/settings', ctrl.listSettings)
sttProtectedRoutes.put('/api/parsifal/stt/settings/active', ctrl.saveActiveProvider)
sttProtectedRoutes.put('/api/parsifal/stt/settings/:provider', ctrl.saveSettings)
sttProtectedRoutes.delete('/api/parsifal/stt/settings/:provider/base-url-preset', ctrl.deleteBaseUrlPreset)
sttProtectedRoutes.delete('/api/parsifal/stt/settings/:provider/secret/:secretName', ctrl.deleteSecret)
sttProtectedRoutes.post('/api/parsifal/stt/transcribe', ctrl.transcribe)
