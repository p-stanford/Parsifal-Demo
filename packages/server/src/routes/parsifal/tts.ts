import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/tts'

export const ttsRoutes = new Router()
export const ttsProtectedRoutes = new Router()

ttsRoutes.post('/api/parsifal/tts', ctrl.generate)
ttsRoutes.post('/api/tts/proxy/audio/speech', ctrl.openaiProxy)

ttsProtectedRoutes.get('/api/parsifal/tts/settings', ctrl.listSettings)
ttsProtectedRoutes.put('/api/parsifal/tts/settings/:provider', ctrl.saveSettings)
ttsProtectedRoutes.delete('/api/parsifal/tts/settings/:provider/base-url-preset', ctrl.deleteBaseUrlPreset)
ttsProtectedRoutes.delete('/api/parsifal/tts/settings/:provider/secret/:secretName', ctrl.deleteSecret)
ttsProtectedRoutes.post('/api/voice/providers/probe', ctrl.probeProvider)
ttsProtectedRoutes.post('/api/parsifal/tts/synthesize', ctrl.synthesize)
