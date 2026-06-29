import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/weixin'

export const weixinRoutes = new Router()

weixinRoutes.get('/api/parsifal/weixin/qrcode', ctrl.getQrcode)
weixinRoutes.get('/api/parsifal/weixin/qrcode/status', ctrl.pollStatus)
weixinRoutes.post('/api/parsifal/weixin/save', ctrl.save)
