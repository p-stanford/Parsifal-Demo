import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/mcp'

export const mcpRoutes = new Router()

mcpRoutes.get('/api/parsifal/mcp/servers', ctrl.listServers)
mcpRoutes.post('/api/parsifal/mcp/servers', ctrl.addServer)
mcpRoutes.patch('/api/parsifal/mcp/servers/:name', ctrl.updateServer)
mcpRoutes.delete('/api/parsifal/mcp/servers/:name', ctrl.removeServer)
mcpRoutes.post('/api/parsifal/mcp/servers/:name/test', ctrl.testServer)
mcpRoutes.get('/api/parsifal/mcp/tools', ctrl.listTools)
mcpRoutes.post('/api/parsifal/mcp/reload', ctrl.reloadMcp)
