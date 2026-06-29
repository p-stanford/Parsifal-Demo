<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { NButton, NEmpty, NSelect, NSpin, NTag, useMessage } from "naive-ui";
import { useI18n } from "vue-i18n";
import {
  fetchPowerBiReports,
  type PowerBiArtifact,
  type PowerBiLogEvent,
  type PowerBiPageSummary,
  type PowerBiProjectSummary,
  type PowerBiRunSummary,
  type PowerBiVisualSummary,
  type PowerBiWorkspaceSummary,
} from "@/api/parsifal/powerbi";
import { getFileDownloadUrl } from "@/api/parsifal/files";
import { useChatStore } from "@/stores/parsifal/chat";
import { copyToClipboard } from "@/utils/clipboard";

const props = defineProps<{
  visible?: boolean;
  workspace?: string | null;
}>();

const { t } = useI18n();
const message = useMessage();
const chatStore = useChatStore();

const reportData = ref<PowerBiWorkspaceSummary | null>(null);
const loading = ref(false);
const error = ref("");
const selectedRunId = ref("");
const selectedProjectId = ref("");
const selectedPageName = ref("");
const loadedWorkspaceKey = ref("");

let refreshTimer: ReturnType<typeof setInterval> | null = null;

const runOptions = computed(() =>
  (reportData.value?.runs || []).map((run) => ({
    label: run.runNumber ? `${t("powerbi.run")} ${run.runNumber}` : run.name,
    value: run.id,
  })),
);

const selectedRun = computed<PowerBiRunSummary | null>(() =>
  reportData.value?.runs.find((run) => run.id === selectedRunId.value) || reportData.value?.runs[0] || null,
);

const projectOptions = computed(() =>
  (selectedRun.value?.projects || []).map((project) => ({
    label: project.name,
    value: project.id,
  })),
);

const selectedProject = computed<PowerBiProjectSummary | null>(() =>
  selectedRun.value?.projects.find((project) => project.id === selectedProjectId.value) ||
  selectedRun.value?.projects[0] ||
  null,
);

const selectedPage = computed<PowerBiPageSummary | null>(() =>
  selectedProject.value?.pages.find((page) => page.name === selectedPageName.value) ||
  selectedProject.value?.pages[0] ||
  null,
);

const pageOptions = computed(() =>
  (selectedProject.value?.pages || []).map((page) => ({
    label: page.displayName,
    value: page.name,
  })),
);

const latestLogEvents = computed(() => {
  const runEvents = selectedRun.value?.recentToolEvents || [];
  if (runEvents.length > 0) return runEvents.slice(-12).reverse();
  return (reportData.value?.latestLogEvents || []).slice(-12).reverse();
});

const currentPowerBiActivity = computed(() => {
  const messages = chatStore.messages;
  let lastUserIndex = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "user") {
      lastUserIndex = i;
      break;
    }
  }

  return messages
    .slice(lastUserIndex + 1)
    .filter((item) => {
      if (item.role !== "tool") return false;
      const name = String(item.toolName || "").toLowerCase();
      const preview = String(item.toolPreview || "").toLowerCase();
      return name.includes("powerbi") ||
        name.includes("pbir") ||
        preview.includes("powerbi chat reports") ||
        preview.includes(".pbip") ||
        preview.includes(".report");
    })
    .slice(-10)
    .reverse();
});

const totalTables = computed(() => selectedProject.value?.tables.length || 0);
const totalColumns = computed(() =>
  selectedProject.value?.tables.reduce((sum, table) => sum + table.columns.length, 0) || 0,
);
const totalMeasures = computed(() =>
  selectedProject.value?.tables.reduce((sum, table) => sum + table.measures.length, 0) || 0,
);

function syncSelection() {
  const runs = reportData.value?.runs || [];
  if (!runs.length) {
    selectedRunId.value = "";
    selectedProjectId.value = "";
    selectedPageName.value = "";
    return;
  }

  if (!runs.some((run) => run.id === selectedRunId.value)) {
    selectedRunId.value = runs[0].id;
  }

  const projects = selectedRun.value?.projects || [];
  if (!projects.some((project) => project.id === selectedProjectId.value)) {
    selectedProjectId.value = projects[0]?.id || "";
  }

  const pages = selectedProject.value?.pages || [];
  if (!pages.some((page) => page.name === selectedPageName.value)) {
    selectedPageName.value = pages[0]?.name || "";
  }
}

async function loadReports({ quiet = false } = {}) {
  if (loading.value) return;
  if (!quiet) error.value = "";
  loading.value = true;
  try {
    reportData.value = await fetchPowerBiReports(props.workspace);
    loadedWorkspaceKey.value = props.workspace?.trim() || "";
    syncSelection();
  } catch (err: any) {
    error.value = err?.message || t("powerbi.loadFailed");
  } finally {
    loading.value = false;
  }
}

function stopAutoRefresh() {
  if (!refreshTimer) return;
  clearInterval(refreshTimer);
  refreshTimer = null;
}

function syncAutoRefresh() {
  stopAutoRefresh();
  if (!props.visible) return;
  refreshTimer = setInterval(() => {
    void loadReports({ quiet: true });
  }, chatStore.isRunActive ? 5000 : 15000);
}

function visualStyle(visual: PowerBiVisualSummary, page: PowerBiPageSummary) {
  return {
    left: `${(visual.x / page.width) * 100}%`,
    top: `${(visual.y / page.height) * 100}%`,
    width: `${(visual.width / page.width) * 100}%`,
    height: `${(visual.height / page.height) * 100}%`,
  };
}

function formatBytes(bytes?: number): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatEvent(event: PowerBiLogEvent): string {
  const phase = event.phase || event.status || t("powerbi.event");
  const tool = event.tool ? ` - ${event.tool}` : "";
  const preview = event.preview ? `: ${event.preview}` : "";
  return `${phase}${tool}${preview}`;
}

function artifactMeta(artifact: PowerBiArtifact): string {
  const parts = [];
  if (artifact.fileCount != null) parts.push(t("powerbi.filesCount", { count: artifact.fileCount }));
  if (artifact.sizeBytes != null) parts.push(formatBytes(artifact.sizeBytes));
  return parts.join(" / ");
}

async function copyPath(path?: string) {
  if (!path) return;
  const ok = await copyToClipboard(path);
  if (ok) message.success(t("common.copied"));
  else message.error(t("powerbi.copyFailed"));
}

function downloadUrl(path: string): string {
  return getFileDownloadUrl(path);
}

watch(
  () => [props.visible, props.workspace, chatStore.isRunActive] as const,
  ([visible, workspace]) => {
    syncAutoRefresh();
    const key = workspace?.trim() || "";
    if (visible && (!reportData.value || loadedWorkspaceKey.value !== key)) void loadReports();
  },
  { immediate: true },
);

watch(selectedRun, syncSelection);
watch(selectedProject, syncSelection);

onMounted(() => {
  if (props.visible) void loadReports();
});

onUnmounted(() => {
  stopAutoRefresh();
});
</script>

<template>
  <div class="powerbi-panel">
    <header class="powerbi-header">
      <div class="powerbi-title-group">
        <h3>{{ t("powerbi.title") }}</h3>
        <span v-if="reportData?.workspace" class="powerbi-workspace" :title="reportData.workspace">
          {{ reportData.workspace }}
        </span>
      </div>
      <NButton size="tiny" :loading="loading" @click="loadReports()">
        {{ t("common.retry") }}
      </NButton>
    </header>

    <div v-if="loading && !reportData" class="powerbi-loading">
      <NSpin size="small" />
    </div>

    <div v-else-if="error" class="powerbi-error">
      {{ error }}
    </div>

    <div v-else-if="!reportData?.runs.length" class="powerbi-empty">
      <NEmpty :description="t('powerbi.empty')" />
    </div>

    <template v-else>
      <section v-if="currentPowerBiActivity.length || latestLogEvents.length" class="powerbi-section">
        <div class="section-heading">
          <span>{{ t("powerbi.progress") }}</span>
          <NTag v-if="chatStore.isRunActive" size="small" type="info" round>
            {{ t("powerbi.live") }}
          </NTag>
        </div>
        <div class="activity-list">
          <div
            v-for="item in currentPowerBiActivity"
            :key="item.id"
            class="activity-row"
            :class="item.toolStatus"
          >
            <span class="activity-dot" />
            <span class="activity-tool">{{ item.toolName }}</span>
            <span v-if="item.toolPreview" class="activity-preview" :title="item.toolPreview">
              {{ item.toolPreview }}
            </span>
          </div>
          <div
            v-for="event in latestLogEvents"
            :key="`${event.ts || ''}-${event.phase || ''}-${event.tool || ''}-${event.preview || ''}`"
            class="activity-row log"
            :class="{ error: !!event.error }"
          >
            <span class="activity-dot" />
            <span class="activity-preview" :title="formatEvent(event)">
              {{ formatEvent(event) }}
            </span>
          </div>
        </div>
      </section>

      <section class="powerbi-section selectors">
        <div class="selector-row">
          <label>{{ t("powerbi.run") }}</label>
          <NSelect v-model:value="selectedRunId" size="small" :options="runOptions" />
        </div>
        <div class="selector-row">
          <label>{{ t("powerbi.project") }}</label>
          <NSelect v-model:value="selectedProjectId" size="small" :options="projectOptions" />
        </div>
      </section>

      <section v-if="selectedRun && selectedProject" class="powerbi-section">
        <div class="stats-grid">
          <div class="stat-cell">
            <span>{{ t("powerbi.pages") }}</span>
            <strong>{{ selectedProject.pageCount }}</strong>
          </div>
          <div class="stat-cell">
            <span>{{ t("powerbi.visuals") }}</span>
            <strong>{{ selectedProject.visualCount }}</strong>
          </div>
          <div class="stat-cell">
            <span>{{ t("powerbi.tables") }}</span>
            <strong>{{ totalTables }}</strong>
          </div>
          <div class="stat-cell">
            <span>{{ t("powerbi.modelFields") }}</span>
            <strong>{{ totalColumns + totalMeasures }}</strong>
          </div>
        </div>
      </section>

      <section v-if="selectedPage && selectedProject" class="powerbi-section report-browser">
        <div class="section-heading">
          <span>{{ t("powerbi.pages") }}</span>
          <NSelect v-model:value="selectedPageName" size="small" :options="pageOptions" class="page-select" />
        </div>

        <div class="page-tabs">
          <button
            v-for="page in selectedProject.pages"
            :key="page.name"
            type="button"
            class="page-tab"
            :class="{ active: selectedPageName === page.name }"
            @click="selectedPageName = page.name"
          >
            {{ page.displayName }}
          </button>
        </div>

        <div class="page-canvas-wrap">
          <div class="page-canvas" :style="{ aspectRatio: `${selectedPage.width} / ${selectedPage.height}` }">
            <div
              v-for="visual in selectedPage.visuals"
              :key="visual.id"
              class="visual-box"
              :style="visualStyle(visual, selectedPage)"
              :title="`${visual.type}: ${visual.title}`"
            >
              <span class="visual-type">{{ visual.type }}</span>
              <strong>{{ visual.title }}</strong>
              <span v-if="visual.fields.length" class="visual-fields">
                {{ visual.fields.slice(0, 3).join(", ") }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section v-if="selectedProject" class="powerbi-section">
        <div class="section-heading">
          <span>{{ t("powerbi.artifacts") }}</span>
        </div>
        <div class="artifact-list">
          <div v-for="artifact in selectedProject.artifacts" :key="artifact.kind" class="artifact-row">
            <div class="artifact-main">
              <span class="artifact-name">{{ artifact.label }}</span>
              <span class="artifact-meta">{{ artifactMeta(artifact) }}</span>
            </div>
            <div class="artifact-actions">
              <NButton size="tiny" quaternary :disabled="!artifact.path" @click="copyPath(artifact.path)">
                {{ t("common.copy") }}
              </NButton>
              <a
                v-if="artifact.kind === 'zip' && artifact.exists && artifact.path"
                class="artifact-download"
                :href="downloadUrl(artifact.path)"
              >
                {{ t("powerbi.download") }}
              </a>
            </div>
          </div>
        </div>
      </section>

      <section v-if="selectedProject?.tables.length" class="powerbi-section model-section">
        <div class="section-heading">
          <span>{{ t("powerbi.semanticModel") }}</span>
          <span class="section-meta">
            {{ t("powerbi.modelSummary", { columns: totalColumns, measures: totalMeasures }) }}
          </span>
        </div>
        <div class="table-list">
          <div v-for="table in selectedProject.tables" :key="table.name" class="table-row">
            <strong>{{ table.name }}</strong>
            <span>
              {{ t("powerbi.tableMeta", { columns: table.columns.length, measures: table.measures.length }) }}
            </span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use "@/styles/variables" as *;

.powerbi-panel {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  background: $bg-card;
}

.powerbi-header {
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid $border-color;
}

.powerbi-title-group {
  min-width: 0;

  h3 {
    margin: 0 0 4px;
    font-size: 14px;
    line-height: 20px;
    color: $text-primary;
  }
}

.powerbi-workspace {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: $text-muted;
  font-size: 11px;
}

.powerbi-loading,
.powerbi-empty,
.powerbi-error {
  flex: 1;
  display: grid;
  place-items: center;
  padding: 24px;
  color: $text-muted;
  text-align: center;
}

.powerbi-error {
  color: $error;
}

.powerbi-section {
  padding: 12px 14px;
  border-bottom: 1px solid $border-color;
}

.section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
  color: $text-primary;
  font-size: 12px;
  font-weight: 600;
}

.section-meta {
  min-width: 0;
  color: $text-muted;
  font-weight: 400;
  text-align: right;
}

.activity-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.activity-row {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  color: $text-secondary;
  font-size: 12px;
  line-height: 18px;

  &.running .activity-dot {
    background: $accent-primary;
    animation: pulse-dot 1s infinite ease-in-out;
  }

  &.done .activity-dot {
    background: $success;
  }

  &.error .activity-dot {
    background: $error;
  }
}

.activity-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: $text-muted;
  flex-shrink: 0;
}

.activity-tool {
  max-width: 44%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: $text-primary;
  font-family: $font-code;
}

.activity-preview {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.selectors {
  display: grid;
  gap: 10px;
}

.selector-row {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  align-items: center;
  gap: 8px;

  label {
    color: $text-muted;
    font-size: 12px;
  }
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.stat-cell {
  min-width: 0;
  padding: 9px 8px;
  border: 1px solid $border-color;
  border-radius: $radius-sm;
  background: $bg-secondary;

  span {
    display: block;
    color: $text-muted;
    font-size: 10px;
    line-height: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  strong {
    display: block;
    margin-top: 2px;
    color: $text-primary;
    font-size: 18px;
    line-height: 22px;
  }
}

.report-browser {
  background: rgba(var(--accent-primary-rgb), 0.02);
}

.page-select {
  width: min(260px, 54%);
}

.page-tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 8px;
}

.page-tab {
  height: 28px;
  flex: 0 0 auto;
  max-width: 180px;
  border: 1px solid $border-color;
  border-radius: $radius-sm;
  background: $bg-card;
  color: $text-secondary;
  padding: 0 9px;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;

  &.active {
    border-color: rgba(var(--accent-primary-rgb), 0.45);
    background: rgba(var(--accent-primary-rgb), 0.1);
    color: $accent-primary;
  }
}

.page-canvas-wrap {
  overflow: auto;
  border: 1px solid $border-color;
  border-radius: $radius-sm;
  background: $bg-secondary;
  padding: 10px;
}

.page-canvas {
  position: relative;
  width: 100%;
  min-width: 460px;
  background:
    linear-gradient(rgba(var(--accent-primary-rgb), 0.05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(var(--accent-primary-rgb), 0.05) 1px, transparent 1px),
    $bg-card;
  background-size: 32px 32px;
  border: 1px solid $border-color;
  border-radius: $radius-sm;
}

.visual-box {
  position: absolute;
  min-width: 28px;
  min-height: 20px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 6px;
  border: 1px solid rgba(var(--accent-primary-rgb), 0.32);
  border-radius: 5px;
  background: rgba(var(--accent-primary-rgb), 0.08);
  overflow: hidden;

  strong,
  span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  strong {
    color: $text-primary;
    font-size: 10px;
    line-height: 13px;
  }
}

.visual-type {
  color: $accent-primary;
  font-size: 9px;
  line-height: 11px;
  text-transform: uppercase;
  font-weight: 700;
}

.visual-fields {
  color: $text-muted;
  font-size: 9px;
  line-height: 11px;
}

.artifact-list,
.table-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.artifact-row,
.table-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid $border-color;
  border-radius: $radius-sm;
  background: $bg-secondary;
}

.artifact-main,
.table-row {
  min-width: 0;
}

.artifact-name,
.table-row strong {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: $text-primary;
  font-size: 12px;
}

.artifact-meta,
.table-row span {
  display: block;
  color: $text-muted;
  font-size: 11px;
  margin-top: 2px;
}

.artifact-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
}

.artifact-download {
  color: $accent-primary;
  font-size: 12px;
  text-decoration: none;
}

.table-row {
  flex-direction: column;
  align-items: flex-start;
}

@keyframes pulse-dot {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 1;
  }
}

@media (max-width: $breakpoint-mobile) {
  .stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .selector-row {
    grid-template-columns: 1fr;
  }

  .page-select {
    width: 100%;
  }
}
</style>
