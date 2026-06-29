<script setup lang="ts">
import { onMounted, onUnmounted, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { darkTheme, NConfigProvider, NMessageProvider, NDialogProvider, NNotificationProvider } from 'naive-ui'
import { getThemeOverrides } from '@/styles/theme'
import { useTheme } from '@/composables/useTheme'
import { setApiKey } from '@/api/client'
import AppSidebar from '@/components/layout/AppSidebar.vue'
import DesktopTitleBar from '@/components/layout/DesktopTitleBar.vue'
import { useKeyboard } from '@/composables/useKeyboard'
import { useAppStore } from '@/stores/parsifal/app'
import SessionSearchModal from '@/components/parsifal/chat/SessionSearchModal.vue'
import AuthEventListener from '@/components/auth/AuthEventListener.vue'
import DefaultCredentialPrompt from '@/components/auth/DefaultCredentialPrompt.vue'
import { readMicrosoftAuthCallback } from '@/utils/microsoft-auth-callback'

const { isDark, isComic } = useTheme()
const appStore = useAppStore()
const route = useRoute()
const router = useRouter()

const themeOverrides = computed(() => getThemeOverrides(isDark.value, isComic.value))
const naiveTheme = computed(() => isDark.value ? darkTheme : null)

const isLoginPage = computed(() => route.name === 'login')
const usesPageSidebar = computed(() =>
  ['parsifal.chat', 'parsifal.session', 'parsifal.history', 'parsifal.historySession', 'parsifal.globalAgent', 'parsifal.globalAgentSession', 'parsifal.groupChat', 'parsifal.groupChatRoom'].includes(route.name as string),
)
const isStandalone = computed(() => route.meta.standalone === true)
const showAppSidebar = computed(() => !isLoginPage.value && !usesPageSidebar.value && !isStandalone.value)
const showMobileMenuButton = computed(() => !isLoginPage.value && (showAppSidebar.value || usesPageSidebar.value))

const isDesktopShell = computed(() =>
  (window as typeof window & { parsifalDesktop?: { isDesktop?: boolean } }).parsifalDesktop?.isDesktop === true,
)
const hasDesktopTitleBar = computed(() => {
  const platform = (window as typeof window & { parsifalDesktop?: { platform?: string } }).parsifalDesktop?.platform
  return isDesktopShell.value && (platform === 'darwin' || platform === 'win32')
})

function handleMobileMenuClick() {
  if (usesPageSidebar.value) {
    window.dispatchEvent(new CustomEvent('parsifal:open-page-sidebar'))
    return
  }
  appStore.toggleSidebar()
}

onMounted(() => {
  const microsoftAuth = readMicrosoftAuthCallback(window.location)
  if (microsoftAuth.token) {
    setApiKey(microsoftAuth.token)
    window.history.replaceState({}, '', microsoftAuth.cleanUrl)
    router.replace('/parsifal/chat')
  } else if (microsoftAuth.error) {
    window.history.replaceState({}, '', microsoftAuth.cleanUrl)
  }
})

watch(isLoginPage, (loginPage) => {
  if (loginPage) {
    appStore.stopHealthPolling()
    return
  }
  appStore.loadModels()
  appStore.startHealthPolling()
}, {
  immediate: true,
})

onUnmounted(() => {
  appStore.stopHealthPolling()
})

useKeyboard()
</script>

<template>
  <NConfigProvider :theme="naiveTheme" :theme-overrides="themeOverrides">
    <NMessageProvider>
      <AuthEventListener />
      <NDialogProvider>
        <NNotificationProvider>
          <div class="app-shell" :class="{ desktop: isDesktopShell, 'desktop-titlebar-host': hasDesktopTitleBar }">
            <DesktopTitleBar v-if="isDesktopShell" />
<div class="app-layout" :class="{ 'no-sidebar': isLoginPage || !showAppSidebar }">
              <button v-if="showMobileMenuButton" class="hamburger-btn" @click="handleMobileMenuClick">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <line x1="4" y1="7" x2="20" y2="7" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="17" x2="20" y2="17" />
                </svg>
              </button>
              <div v-if="!isLoginPage && showAppSidebar && appStore.sidebarOpen" class="mobile-backdrop" @click="appStore.closeSidebar" />
              <AppSidebar v-if="!isLoginPage && showAppSidebar" />
              <main class="app-main">
                <router-view />
              </main>
            </div>
          </div>
          <SessionSearchModal />
          <DefaultCredentialPrompt />
        </NNotificationProvider>
      </NDialogProvider>
    </NMessageProvider>
  </NConfigProvider>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.app-shell {
  height: calc(100 * var(--vh));
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background-color: $bg-primary;
}

.app-layout {
  display: flex;
  flex: 1;
  min-height: 0;
  width: 100%;
  max-width: 100%;
  overflow: hidden;

  &.no-sidebar {
    display: block;
  }
}

.app-shell.desktop-titlebar-host .app-layout {
  --vh: calc(1vh - 0.36px);
}

.app-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  background-color: $bg-primary;

  .no-sidebar & {
    height: 100%;
  }
}

</style>
