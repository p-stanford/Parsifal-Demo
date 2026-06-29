<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  NButton,
  NInput,
  NRadioButton,
  NRadioGroup,
  NSpin,
  NStep,
  NSteps,
  NTag,
} from 'naive-ui'
import {
  analyze,
  analyzeUpload,
  fetchAudit,
  fetchDetector,
  reset,
  simulateExport,
  tamper,
  type AnalyzeResponse,
  type DetectorInfo,
} from '@/api/parsifal/governance'
import AuditLog from '@/components/parsifal/governance/AuditLog.vue'
import DetectionTable from '@/components/parsifal/governance/DetectionTable.vue'
import UploadPanel from '@/components/parsifal/governance/UploadPanel.vue'

const { t } = useI18n()

const sampleText = 'Prepare a billing summary for Acme Corp. Contact Jane Doe at jane.doe@acme.com (phone 555-123-4567, SSN 123-45-6789).'

const noteText = ref('')
const sessionId = ref('')
const response = ref<AnalyzeResponse | null>(null)
const detector = ref<DetectorInfo | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const exportResult = ref<{ allowed: boolean; blocked: boolean; message?: string } | null>(null)
const currentStep = ref(0)
const totalSteps = 6
const source = ref<'sample' | 'upload'>('sample')

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function fetchDetectorStatus() {
  try {
    detector.value = await fetchDetector()
  } catch (err) {
    error.value = formatError(err)
  }
}

async function runAnalysis() {
  loading.value = true
  error.value = null
  exportResult.value = null
  try {
    const r = await analyze(sessionId.value || undefined, noteText.value || sampleText)
    response.value = r
    sessionId.value = r.sessionId
  } catch (err) {
    error.value = formatError(err)
  } finally {
    loading.value = false
  }
}

async function handleUpload(file: File) {
  loading.value = true
  error.value = null
  exportResult.value = null
  try {
    const r = await analyzeUpload(file, sessionId.value || undefined)
    response.value = r
    sessionId.value = r.sessionId
  } catch (err) {
    error.value = formatError(err)
  } finally {
    loading.value = false
  }
}

async function handleVerifyChain() {
  if (!sessionId.value || !response.value) return
  loading.value = true
  try {
    const r = await fetchAudit(sessionId.value)
    response.value.audit = r.audit
    response.value.chain = r.chain
  } catch (err) {
    error.value = formatError(err)
  } finally {
    loading.value = false
  }
}

async function handleTamper() {
  if (!sessionId.value || !response.value) return
  loading.value = true
  try {
    const r = await tamper(sessionId.value)
    response.value.chain = r.chain
    await handleVerifyChain()
  } catch (err) {
    error.value = formatError(err)
  } finally {
    loading.value = false
  }
}

async function handleReset() {
  if (!sessionId.value) return
  loading.value = true
  try {
    await reset(sessionId.value)
    await runAnalysis()
    currentStep.value = 0
  } catch (err) {
    error.value = formatError(err)
  } finally {
    loading.value = false
  }
}

async function handleExport() {
  exportResult.value = await simulateExport()
}

function nextStep() {
  if (currentStep.value < totalSteps - 1) currentStep.value++
}

function prevStep() {
  if (currentStep.value > 0) currentStep.value--
}

function startOver() {
  currentStep.value = 0
}

onMounted(() => {
  void fetchDetectorStatus()
  void runAnalysis()
})
</script>

<template>
  <div class="governance-demo-view">
    <header class="page-header">
      <h2 class="header-title">{{ t('governanceDemo.title') }}</h2>
    </header>

    <div class="governance-content">
      <NSpin :show="loading && !response" :description="source === 'upload' ? t('governanceDemo.upload.analyzing') : undefined">
        <div v-if="error" class="error-banner">
          <NTag type="error" :bordered="false">{{ t('governanceDemo.error', { message: error }) }}</NTag>
        </div>

        <div v-if="!response && !loading" class="intro-card card">
          <h3 class="intro-title">{{ t('governanceDemo.introTitle') }}</h3>
          <p class="intro-body">{{ t('governanceDemo.introBody') }}</p>

          <NRadioGroup v-model:value="source" size="small" class="source-toggle">
            <NRadioButton value="sample">{{ t('governanceDemo.upload.useSample') }}</NRadioButton>
            <NRadioButton value="upload">{{ t('governanceDemo.upload.useUpload') }}</NRadioButton>
          </NRadioGroup>

          <div v-if="source === 'sample'" class="source-panel">
            <NInput
              v-model:value="noteText"
              type="textarea"
              :placeholder="t('governanceDemo.notePlaceholder')"
              :autosize="{ minRows: 2, maxRows: 4 }"
              class="intro-input"
            />
            <NButton type="primary" :loading="loading" @click="runAnalysis">
              {{ t('governanceDemo.navStart') }}
            </NButton>
          </div>

          <div v-else class="source-panel">
            <UploadPanel :loading="loading" @upload="handleUpload" />
          </div>
        </div>

        <div v-if="response" class="walkthrough">
          <div class="progress-rail">
            <NSteps :current="currentStep + 1">
              <NStep :title="t('governanceDemo.stage1Title')" />
              <NStep :title="t('governanceDemo.stage2Title')" />
              <NStep :title="t('governanceDemo.stage3Title')" />
              <NStep :title="t('governanceDemo.stage4Title')" />
              <NStep :title="t('governanceDemo.stage5Title')" />
              <NStep :title="t('governanceDemo.stage6Title')" />
            </NSteps>
            <p class="step-indicator">
              {{ t('governanceDemo.stepIndicator', { current: currentStep + 1, total: totalSteps }) }}
            </p>
          </div>
          <div v-if="response.extraction" class="extraction-banner">
            <div class="extraction-row">
              <span class="extraction-field">
                <strong>{{ t('governanceDemo.upload.filename') }}:</strong> {{ response.extraction.filename }}
              </span>
              <span class="extraction-field">
                <strong>{{ t('governanceDemo.upload.kind') }}:</strong> {{ response.extraction.kind }}
              </span>
              <span v-if="response.extraction.pages != null" class="extraction-field">
                <strong>{{ t('governanceDemo.upload.pages') }}:</strong> {{ response.extraction.pages }}
              </span>
              <span class="extraction-field">
                <strong>{{ t('governanceDemo.upload.chars') }}:</strong> {{ response.extraction.chars.toLocaleString() }}
              </span>
            </div>
            <div class="extraction-tags">
              <NTag v-if="response.extraction.ocrUsed" type="info" size="small" :bordered="false">
                {{ t('governanceDemo.upload.ocrUsed') }}
              </NTag>
              <NTag v-if="response.extraction.truncated" type="warning" size="small" :bordered="false">
                {{ t('governanceDemo.upload.truncated') }}
              </NTag>
              <span v-if="response.extraction.note" class="extraction-note">
                <strong>{{ t('governanceDemo.upload.scannedNote') }}:</strong> {{ response.extraction.note }}
              </span>
            </div>
          </div>

          <div class="step-cards">
            <!-- Step 1: Input -->
            <div v-if="currentStep === 0" class="step-card card">
              <div class="step-header">
                <h3 class="step-headline">{{ t('governanceDemo.step1Headline') }}</h3>
                <p class="step-caption">{{ t('governanceDemo.step1Caption') }}</p>
              </div>
              <div class="step-body">
                <div v-if="response.input.structured" class="field-label">{{ t('governanceDemo.stage1Structured') }}</div>
                <pre v-if="response.input.structured" class="json-block">{{ JSON.stringify(response.input.structured, null, 2) }}</pre>
                <div class="field-label">{{ t('governanceDemo.stage1Note') }}</div>
                <p class="note-text">{{ response.input.note }}</p>
              </div>
            </div>

            <!-- Step 2: Detection -->
            <div v-if="currentStep === 1" class="step-card card">
              <div class="step-header">
                <h3 class="step-headline">{{ t('governanceDemo.step2Headline') }}</h3>
                <p class="step-caption">{{ t('governanceDemo.step2Caption') }}</p>
              </div>
              <div class="step-body">
                <div v-if="detector" class="detector-line">
                  <NTag :type="detector.provisioned ? 'success' : 'warning'" :bordered="false" size="small">
                    {{ detector.provisioned ? t('governanceDemo.detectorProvisioned') : t('governanceDemo.detectorNotProvisioned') }}
                  </NTag>
                  <span class="detector-note">{{ detector.note || t('governanceDemo.detectorFallback') }}</span>
                </div>
                <DetectionTable :detections="response.detections" />
              </div>
            </div>

            <!-- Step 3: Masking -->
            <div v-if="currentStep === 2" class="step-card card">
              <div class="step-header">
                <h3 class="step-headline">{{ t('governanceDemo.step3Headline') }}</h3>
                <p class="step-caption">{{ t('governanceDemo.step3Caption') }}</p>
              </div>
              <div class="step-body">
                <MaskingStage :raw="response.input.modelInputText" :masked="response.masked" />
              </div>
            </div>

            <!-- Step 4: Round-trip -->
            <div v-if="currentStep === 3" class="step-card card">
              <div class="step-header">
                <h3 class="step-headline">{{ t('governanceDemo.step4Headline') }}</h3>
                <p class="step-caption">{{ t('governanceDemo.step4Caption') }}</p>
              </div>
              <div class="step-body">
                <pre class="text-block">{{ response.unmasked }}</pre>
                <NTag :type="response.roundTripOk ? 'success' : 'error'" :bordered="false" size="small">
                  {{ response.roundTripOk ? t('governanceDemo.stage4Reversible') : t('governanceDemo.stage4Failed') }}
                </NTag>
              </div>
            </div>

            <!-- Step 5: Audit log -->
            <div v-if="currentStep === 4" class="step-card card">
              <div class="step-header">
                <h3 class="step-headline">{{ t('governanceDemo.step5Headline') }}</h3>
                <p class="step-caption">{{ t('governanceDemo.step5Caption') }}</p>
              </div>
              <div class="step-body">
                <AuditLog :audit="response.audit" :chain="response.chain" />
                <div class="audit-actions">
                  <NTag
                    :type="response.chain.ok ? 'success' : 'error'"
                    :bordered="false"
                    size="small"
                  >
                    {{ response.chain.ok
                      ? t('governanceDemo.stage5ChainVerified')
                      : t('governanceDemo.stage5ChainBroken', { seq: response.chain.brokenAtSeq ?? '?' }) }}
                  </NTag>
                  <div class="audit-buttons">
                    <NButton size="small" :loading="loading" @click="handleVerifyChain">
                      {{ t('governanceDemo.stage5VerifyChain') }}
                    </NButton>
                    <NButton size="small" :loading="loading" @click="handleTamper">
                      {{ t('governanceDemo.stage5Tamper') }}
                    </NButton>
                    <NButton size="small" :loading="loading" @click="handleReset">
                      {{ t('governanceDemo.stage5ResetDemo') }}
                    </NButton>
                  </div>
                </div>
              </div>
            </div>

            <!-- Step 6: Read-only mode -->
            <div v-if="currentStep === 5" class="step-card card">
              <div class="step-header">
                <h3 class="step-headline">{{ t('governanceDemo.step6Headline') }}</h3>
                <p class="step-caption">{{ t('governanceDemo.step6Caption') }}</p>
              </div>
              <div class="step-body">
                <p class="readonly-description">{{ t('governanceDemo.stage6Description') }}</p>
                <NButton size="small" :loading="loading" @click="handleExport">
                  {{ t('governanceDemo.stage6Export') }}
                </NButton>
                <div v-if="exportResult" class="readonly-result">
                  <NTag :type="exportResult.blocked ? 'error' : 'success'" :bordered="false" size="small">
                    {{ exportResult.blocked
                      ? t('governanceDemo.stage6Blocked', { status: '403' })
                      : t('governanceDemo.stage6Allowed') }}
                  </NTag>
                  <span v-if="exportResult.message" class="readonly-message">{{ exportResult.message }}</span>
                </div>
              </div>
            </div>
          </div>

          <div class="step-footer">
            <NButton :disabled="currentStep === 0" @click="prevStep">
              {{ t('governanceDemo.navBack') }}
            </NButton>
            <NButton v-if="currentStep < totalSteps - 1" type="primary" :disabled="currentStep === totalSteps - 1" @click="nextStep">
              {{ t('governanceDemo.navNext') }}
            </NButton>
            <NButton v-else type="primary" @click="startOver">
              {{ t('governanceDemo.navRestart') }}
            </NButton>
          </div>
        </div>
      </NSpin>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.governance-demo-view {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.page-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  padding: 20px;
  border-bottom: 1px solid $border-color;
}

.header-title {
  margin: 0;
  color: $text-primary;
  font-size: 16px;
  font-weight: 600;
}

.governance-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}

.error-banner {
  margin-bottom: 16px;
}

.card {
  padding: 16px;
  background: $bg-card;
  border: 1px solid $border-color;
  border-radius: $radius-md;
}

.intro-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 16px;
  max-width: 640px;
  margin: 60px auto;
  text-align: center;
}

.intro-title {
  align-self: center;
  margin: 0;
  color: $text-primary;
  font-size: 18px;
  font-weight: 600;
}

.intro-body {
  align-self: center;
  margin: 0;
  color: $text-secondary;
  font-size: 14px;
  line-height: 1.6;
}

.intro-input {
  width: 100%;
  text-align: left;
}

.walkthrough {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 960px;
  margin: 0 auto;
}

.progress-rail {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.step-indicator {
  margin: 0;
  color: $text-secondary;
  font-size: 13px;
  text-align: center;
}

.step-cards {
  min-height: 320px;
}

.step-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.step-header {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.step-headline {
  margin: 0;
  color: $text-primary;
  font-size: 16px;
  font-weight: 600;
}

.step-caption {
  margin: 0;
  color: $text-secondary;
  font-size: 14px;
  line-height: 1.5;
}

.step-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detector-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.detector-note {
  color: $text-secondary;
  font-size: 13px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  color: $text-muted;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.json-block,
.text-block {
  margin: 0;
  padding: 10px;
  font-family: $font-code;
  font-size: 12px;
  line-height: 1.5;
  color: $text-primary;
  background: $bg-secondary;
  border: 1px solid $border-light;
  border-radius: $radius-sm;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow: auto;
}

.note-text {
  margin: 0;
  font-size: 13px;
  color: $text-secondary;
}

.audit-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid $border-light;
}

.audit-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
}

.readonly-description {
  margin: 0;
  font-size: 13px;
  color: $text-secondary;
}

.readonly-result {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.readonly-message {
  font-size: 11px;
  color: $text-muted;
  font-family: $font-code;
}

.source-toggle {
  align-self: center;
}

.source-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
}

.extraction-banner {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: $bg-secondary;
  border: 1px solid $border-light;
  border-radius: $radius-md;
}

.extraction-row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.extraction-field {
  font-size: 13px;
  color: $text-secondary;
}

.extraction-field strong {
  color: $text-primary;
}

.extraction-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.extraction-note {
  font-size: 12px;
  color: $text-secondary;
}

.step-footer {
  display: flex;
  justify-content: space-between;
  padding-top: 8px;
}

@media (max-width: $breakpoint-mobile) {
  .page-header {
    padding: 16px;
  }

  .governance-content {
    padding: 16px;
  }

  .intro-card {
    margin: 40px auto;
  }
}
</style>
