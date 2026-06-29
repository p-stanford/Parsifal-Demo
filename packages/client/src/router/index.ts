import { createRouter, createWebHashHistory } from 'vue-router'
import { hasApiKey, isStoredSuperAdmin, setApiKey } from '@/api/client'
import { isDemoHiddenRouteName, parsifalDemoMode } from '@/config/demo-mode'
import { readMicrosoftAuthCallback } from '@/utils/microsoft-auth-callback'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/parsifal/chat',
      name: 'parsifal.chat',
      component: () => import('@/views/parsifal/ChatView.vue'),
    },
    {
      path: '/parsifal/session/:sessionId',
      name: 'parsifal.session',
      component: () => import('@/views/parsifal/ChatView.vue'),
    },
    {
      path: '/parsifal/history',
      name: 'parsifal.history',
      component: () => import('@/views/parsifal/HistoryView.vue'),
    },
    {
      path: '/parsifal/history/session/:sessionId',
      name: 'parsifal.historySession',
      component: () => import('@/views/parsifal/HistoryView.vue'),
    },
    {
      path: '/parsifal/global-agent',
      name: 'parsifal.globalAgent',
      component: () => import('@/views/parsifal/GlobalAgentView.vue'),
    },
    {
      path: '/parsifal/global-agent/session/:sessionId',
      name: 'parsifal.globalAgentSession',
      component: () => import('@/views/parsifal/GlobalAgentView.vue'),
    },
    {
      path: '/parsifal/jobs',
      name: 'parsifal.jobs',
      component: () => import('@/views/parsifal/JobsView.vue'),
    },
    {
      path: '/parsifal/kanban',
      name: 'parsifal.kanban',
      component: () => import('@/views/parsifal/KanbanView.vue'),
    },
    {
      path: '/parsifal/models',
      name: 'parsifal.models',
      component: () => import('@/views/parsifal/ModelsView.vue'),
    },
    {
      path: '/parsifal/profiles',
      name: 'parsifal.profiles',
      component: () => import('@/views/parsifal/ProfilesView.vue'),
      meta: { requiresSuperAdmin: true },
    },
    {
      path: '/parsifal/logs',
      name: 'parsifal.logs',
      component: () => import('@/views/parsifal/LogsView.vue'),
    },
    {
      path: '/parsifal/usage',
      name: 'parsifal.usage',
      component: () => import('@/views/parsifal/UsageView.vue'),
    },
    {
      path: '/parsifal/performance',
      name: 'parsifal.performance',
      component: () => import('@/views/parsifal/PerformanceView.vue'),
      meta: { requiresSuperAdmin: true },
    },
    {
      path: '/parsifal/skills-usage',
      name: 'parsifal.skillsUsage',
      component: () => import('@/views/parsifal/SkillsUsageView.vue'),
    },
    {
      path: '/parsifal/skills',
      name: 'parsifal.skills',
      component: () => import('@/views/parsifal/SkillsView.vue'),
    },
    {
      path: '/parsifal/plugins',
      name: 'parsifal.plugins',
      component: () => import('@/views/parsifal/PluginsView.vue'),
    },
    {
      path: '/parsifal/memory',
      name: 'parsifal.memory',
      component: () => import('@/views/parsifal/MemoryView.vue'),
    },
    {
      path: '/parsifal/settings',
      name: 'parsifal.settings',
      component: () => import('@/views/parsifal/SettingsView.vue'),
    },
    {
      path: '/parsifal/channels',
      name: 'parsifal.channels',
      component: () => import('@/views/parsifal/ChannelsView.vue'),
    },
    {
      path: '/parsifal/terminal',
      name: 'parsifal.terminal',
      component: () => import('@/views/parsifal/TerminalView.vue'),
      meta: { requiresSuperAdmin: true },
    },
    {
      path: '/parsifal/devices',
      name: 'parsifal.devices',
      component: () => import('@/views/parsifal/DevicesView.vue'),
    },
    {
      path: '/parsifal/group-chat',
      name: 'parsifal.groupChat',
      component: () => import('@/views/parsifal/GroupChatView.vue'),
    },
    {
      path: '/parsifal/group-chat/room/:roomId',
      name: 'parsifal.groupChatRoom',
      component: () => import('@/views/parsifal/GroupChatView.vue'),
    },
    {
      path: '/parsifal/files',
      name: 'parsifal.files',
      component: () => import('@/views/parsifal/FilesView.vue'),
    },
    {
      path: '/parsifal/coding-agents',
      name: 'parsifal.codingAgents',
      component: () => import('@/views/parsifal/CodingAgentsView.vue'),
    },
    {
      path: '/parsifal/version-preview',
      name: 'parsifal.versionPreview',
      component: () => import('@/views/parsifal/VersionPreviewView.vue'),
      meta: { requiresSuperAdmin: true },
    },
    {
      path: '/parsifal/mcp',
      name: 'parsifal.mcp',
      component: () => import('@/views/parsifal/McpManagerView.vue'),
      meta: { requiresSuperAdmin: true },
    },
    {
      path: '/parsifal/governance',
      name: 'parsifal.governance',
      component: () => import('@/views/parsifal/GovernanceDemoView.vue'),
      meta: { public: true, standalone: true },
    },
    {
      path: '/parsifal/:pathMatch(.*)*',
      redirect: to => {
        const pathMatch = to.params.pathMatch
        const suffix = Array.isArray(pathMatch) ? pathMatch.join('/') : String(pathMatch || '')
        return {
          path: suffix ? `/parsifal/${suffix}` : '/parsifal/chat',
          query: to.query,
          hash: to.hash,
        }
      },
    },
  ],
})

router.beforeEach((to, _from, next) => {
  const microsoftAuth = readMicrosoftAuthCallback(window.location)
  if (microsoftAuth.token || microsoftAuth.error) {
    if (microsoftAuth.token) setApiKey(microsoftAuth.token)
    window.history.replaceState({}, '', microsoftAuth.cleanUrl || '/')
    next(microsoftAuth.token ? { path: '/parsifal/chat', replace: true } : { name: 'login', replace: true })
    return
  }

  // Public pages don't need auth
  if (to.meta.public) {
    // Already has key, skip login
    if (to.name === 'login' && hasApiKey()) {
      next({ path: '/parsifal/chat' })
      return
    }
    next()
    return
  }

  // All other pages require token
  if (!hasApiKey()) {
    next({ name: 'login', query: { redirect: to.fullPath } })
    return
  }

  if (isDemoHiddenRouteName(to.name)) {
    next({ name: 'parsifal.chat' })
    return
  }

  if (to.meta.requiresSuperAdmin && !isStoredSuperAdmin() && !(parsifalDemoMode && to.name === 'parsifal.mcp')) {
    next({ name: 'parsifal.chat' })
    return
  }

  next()
})

export default router
