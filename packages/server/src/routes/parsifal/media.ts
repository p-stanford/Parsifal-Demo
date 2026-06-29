import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/media'

export const mediaRoutes = new Router()

mediaRoutes.post('/api/parsifal/media/grok-image-to-video', ctrl.grokImageToVideo)
mediaRoutes.post('/api/parsifal/media/apikey-image-generate', ctrl.apiKeyImageGenerate)
