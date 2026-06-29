<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  NTabs,
  NTabPane,
  NSpin,
} from "naive-ui";
import { useI18n } from "vue-i18n";
import { useSettingsStore } from "@/stores/parsifal/settings";
import DisplaySettings from "@/components/parsifal/settings/DisplaySettings.vue";
import AgentSettings from "@/components/parsifal/settings/AgentSettings.vue";
import GatewayAutoStartSettings from "@/components/parsifal/settings/GatewayAutoStartSettings.vue";
import MemorySettings from "@/components/parsifal/settings/MemorySettings.vue";
import CompressionSettings from "@/components/parsifal/settings/CompressionSettings.vue";
import SessionSettings from "@/components/parsifal/settings/SessionSettings.vue";
import PrivacySettings from "@/components/parsifal/settings/PrivacySettings.vue";
import ModelSettings from "@/components/parsifal/settings/ModelSettings.vue";
import AccountSettings from "@/components/parsifal/settings/AccountSettings.vue";
import UserManagementSettings from "@/components/parsifal/settings/UserManagementSettings.vue";
import VoiceSettings from "@/components/parsifal/settings/VoiceSettings.vue";
import { getStoredUsername, isStoredSuperAdmin } from "@/api/client";
import { useProfilesStore } from "@/stores/parsifal/profiles";
import { parsifalDemoMode } from "@/config/demo-mode";
import LanguageSwitch from "@/components/layout/LanguageSwitch.vue";
import ThemeSwitch from "@/components/layout/ThemeSwitch.vue";

const settingsStore = useSettingsStore();
const profilesStore = useProfilesStore();
const { t } = useI18n();
const canManageUsers = !parsifalDemoMode && isStoredSuperAdmin();
const route = useRoute();
const router = useRouter();
const currentUsername = computed(() => getStoredUsername());
const defaultTab = computed(() => parsifalDemoMode ? "display" : "account");
const activeTab = ref(defaultTab.value);

const validTabs = computed(() => new Set([
  ...(parsifalDemoMode ? [] : ["account"]),
  ...(canManageUsers ? ["users"] : []),
  "display",
  ...(parsifalDemoMode ? [] : ["agent"]),
  "memory",
  "compression",
  "session",
  "privacy",
  ...(parsifalDemoMode ? [] : ["models", "voice"]),
]));

function normalizeTab(value: unknown): string {
  const tab = typeof value === "string" ? value : "";
  return validTabs.value.has(tab) ? tab : defaultTab.value;
}

function handleTabUpdate(tab: string) {
  activeTab.value = normalizeTab(tab);
  router.replace({
    query: {
      ...route.query,
      tab: activeTab.value === defaultTab.value ? undefined : activeTab.value,
    },
  });
}

watch(() => route.query.tab, (tab) => {
  activeTab.value = normalizeTab(tab);
}, { immediate: true });

async function loadSettingsForProfile() {
  if (!profilesStore.activeProfileName || profilesStore.profiles.length === 0) {
    await profilesStore.fetchProfiles();
  }
  await settingsStore.fetchSettings();
}

onMounted(() => {
  if (parsifalDemoMode) return;
  void loadSettingsForProfile();
});
</script>

<template>
  <div class="settings-view">
    <header class="page-header">
      <h2 class="header-title">{{ t("settings.title") }}</h2>
    </header>

    <div v-if="parsifalDemoMode" class="settings-content demo-settings-content">
      <section class="settings-section demo-settings-section">
        <h3 class="section-title">{{ t("settings.tabs.account") }}</h3>
        <div class="demo-account-value">{{ currentUsername }}</div>
      </section>
      <section class="settings-section demo-settings-section">
        <h3 class="section-title">{{ t("language.label") }}</h3>
        <LanguageSwitch />
      </section>
      <section class="settings-section demo-settings-section">
        <h3 class="section-title">{{ t("settings.display.theme") }}</h3>
        <ThemeSwitch />
      </section>
    </div>

    <div v-else class="settings-content">
      <NSpin
        :show="settingsStore.loading || settingsStore.saving"
        size="large"
        :description="t('common.loading')"
      >
        <NTabs v-model:value="activeTab" type="line" animated @update:value="handleTabUpdate">
          <NTabPane v-if="!parsifalDemoMode" name="account" :tab="t('settings.tabs.account')">
            <AccountSettings />
          </NTabPane>
          <NTabPane v-if="canManageUsers" name="users" :tab="t('settings.tabs.users')">
            <UserManagementSettings />
          </NTabPane>
          <NTabPane name="display" :tab="t('settings.tabs.display')">
            <DisplaySettings />
          </NTabPane>
          <NTabPane v-if="!parsifalDemoMode" name="agent" :tab="t('settings.tabs.agent')">
            <AgentSettings />
            <GatewayAutoStartSettings />
          </NTabPane>
          <NTabPane name="memory" :tab="t('settings.tabs.memory')">
            <MemorySettings />
          </NTabPane>
          <NTabPane name="compression" :tab="t('settings.tabs.compression')">
            <CompressionSettings />
          </NTabPane>
          <NTabPane name="session" :tab="t('settings.tabs.session')">
            <SessionSettings />
          </NTabPane>
          <NTabPane name="privacy" :tab="t('settings.tabs.privacy')">
            <PrivacySettings />
          </NTabPane>
          <NTabPane v-if="!parsifalDemoMode" name="models" :tab="t('settings.tabs.models')">
            <ModelSettings />
          </NTabPane>
          <NTabPane v-if="!parsifalDemoMode" name="voice" :tab="t('settings.tabs.voice')">
            <VoiceSettings />
          </NTabPane>
        </NTabs>
      </NSpin>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "@/styles/variables" as *;

.settings-view {
  height: calc(100 * var(--vh));
  display: flex;
  flex-direction: column;
}

.settings-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}

.demo-settings-content {
  display: grid;
  gap: 16px;
  align-content: start;
  max-width: 560px;
}

.settings-section {
  padding: 16px 0;
  border-bottom: 1px solid var(--border-color);
}

.section-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.demo-account-value {
  font-size: 14px;
  color: var(--text-secondary);
}
</style>
