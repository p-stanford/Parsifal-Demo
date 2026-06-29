import type { Context, Next } from 'koa'
import { demoModeGuard } from '../demo-mode'
import { auditReadonlyGuard } from '../audit-mode'

// Shared route modules
import { healthRoutes } from './health'
import { webhookRoutes } from './webhook'
import { uploadRoutes } from './upload'
import { updateRoutes } from './update'
import { authPublicRoutes, authProtectedRoutes } from './auth'
import { devicePublicRoutes, deviceRoutes } from './devices'
import { codingAgentRoutes } from './coding-agents'
import { apiDocsRoutes } from './api-docs'
import { claudeCodeProxyRoutes } from './claude-code-proxy'
import { codexProxyRoutes } from './codex-proxy'

// Parsifal route modules
import { sessionRoutes } from './parsifal/sessions'
import { profileRoutes } from './parsifal/profiles'
import { skillRoutes } from './parsifal/skills'
import { pluginRoutes } from './parsifal/plugins'
import { memoryRoutes } from './parsifal/memory'
import { modelRoutes } from './parsifal/models'
import { providerRoutes } from './parsifal/providers'
import { configRoutes } from './parsifal/config'
import { logRoutes } from './parsifal/logs'
import { codexAuthRoutes } from './parsifal/codex-auth'
import { nousAuthRoutes } from './parsifal/nous-auth'
import { copilotAuthRoutes } from './parsifal/copilot-auth'
import { xaiAuthRoutes } from './parsifal/xai-auth'
import { anthropicAuthRoutes } from './parsifal/anthropic-auth'
import { geminiAuthRoutes } from './parsifal/gemini-auth'
import { weixinRoutes } from './parsifal/weixin'
import { fileRoutes } from './parsifal/files'
import { downloadRoutes } from './parsifal/download'
import { jobRoutes } from './parsifal/jobs'
import { cronHistoryRoutes } from './parsifal/cron-history'
import { kanbanRoutes } from './parsifal/kanban'
import { ttsRoutes, ttsProtectedRoutes } from './parsifal/tts'
import { sttProtectedRoutes } from './parsifal/stt'
import { mediaRoutes } from './parsifal/media'
import { groupChatRoutes, setGroupChatServer } from './parsifal/group-chat'
import { chatRunRoutes } from './parsifal/chat-run'
import { performanceMonitorRoutes } from './parsifal/performance-monitor'
import { mcpRoutes } from './parsifal/mcp'
import { cartusRoutes } from './parsifal/cartus'
import { lodestarRoutes } from './parsifal/lodestar'
import { governanceDemoRoutes } from './parsifal/governance-demo'
import { powerBiRoutes } from './parsifal/powerbi'
import { runtimeVersionRoutes } from './parsifal/runtime-versions'
import { writeGateRoutes } from './parsifal/write-gate'

/**
 * Register all routes on the Koa app.
 * Public routes are registered first, then auth middleware,
 * then all protected routes.
 */
export function registerRoutes(app: any, authMiddleware: Array<(ctx: Context, next: Next) => Promise<void>>) {
  app.use(demoModeGuard)
  app.use(auditReadonlyGuard)

  // --- Public routes (no auth required) ---
  app.use(healthRoutes.routes())
  app.use(webhookRoutes.routes())
  app.use(authPublicRoutes.routes())
  app.use(devicePublicRoutes.routes())
  app.use(claudeCodeProxyRoutes.routes())
  app.use(codexProxyRoutes.routes())
  app.use(ttsRoutes.routes())
  app.use(apiDocsRoutes.routes())
  app.use(governanceDemoRoutes.routes())  // Governance pipeline demo (public, demo-session scoped)

  // --- Auth middleware: all routes below require authentication ---
  authMiddleware.forEach((middleware) => app.use(middleware))

  // --- Protected routes (auth required) ---
  app.use(authProtectedRoutes.routes())
  app.use(deviceRoutes.routes())
  app.use(uploadRoutes.routes())
  app.use(updateRoutes.routes())           // Must be before proxy (proxy catch-all matches everything)
  app.use(codingAgentRoutes.routes())
  app.use(sessionRoutes.routes())
  app.use(profileRoutes.routes())
  app.use(skillRoutes.routes())
  app.use(pluginRoutes.routes())
  app.use(memoryRoutes.routes())
  app.use(modelRoutes.routes())
  app.use(providerRoutes.routes())
  app.use(configRoutes.routes())
  app.use(logRoutes.routes())
  app.use(codexAuthRoutes.routes())
  app.use(nousAuthRoutes.routes())
  app.use(copilotAuthRoutes.routes())
  app.use(xaiAuthRoutes.routes())
  app.use(anthropicAuthRoutes.routes())
  app.use(geminiAuthRoutes.routes())
  app.use(weixinRoutes.routes())
  app.use(chatRunRoutes.routes())
  app.use(groupChatRoutes.routes())
  app.use(fileRoutes.routes())
  app.use(downloadRoutes.routes())
  app.use(jobRoutes.routes())
  app.use(cronHistoryRoutes.routes())
  app.use(kanbanRoutes.routes())
  app.use(ttsProtectedRoutes.routes())
  app.use(sttProtectedRoutes.routes())
  app.use(mediaRoutes.routes())
  app.use(performanceMonitorRoutes.routes())
  app.use(mcpRoutes.routes())                   // MCP management
  app.use(powerBiRoutes.routes())               // Power BI report browser
  app.use(runtimeVersionRoutes.routes())         // Runtime and version management
  app.use(writeGateRoutes.routes())              // Parsifal Agent write approval review
  app.use(cartusRoutes.routes())               // Cartus billing headless runs
  app.use(lodestarRoutes.routes())             // Lodestar scrub headless runs
}
