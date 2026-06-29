<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  raw: string
  masked: string
}>()

const { t } = useI18n()

const pseudonymPattern = /[A-Z]+_\d+/g

const maskedHtml = computed(() => {
  const parts: string[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = pseudonymPattern.exec(props.masked)) !== null) {
    const before = props.masked.slice(lastIndex, match.index)
    if (before) parts.push(escapeHtml(before))
    parts.push(`<span class="pseudonym-token">${escapeHtml(match[0])}</span>`)
    lastIndex = match.index + match[0].length
  }
  const tail = props.masked.slice(lastIndex)
  if (tail) parts.push(escapeHtml(tail))
  return parts.join('')
})

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
</script>

<template>
  <div class="masking-stage">
    <div class="masking-panels">
      <div class="masking-panel">
        <div class="panel-label">{{ t('governanceDemo.stage3Raw') }}</div>
        <pre class="panel-text">{{ raw }}</pre>
      </div>
      <div class="masking-panel">
        <div class="panel-label">{{ t('governanceDemo.stage3Masked') }}</div>
        <pre class="panel-text" v-html="maskedHtml" />
      </div>
    </div>
    <p class="masking-caption">{{ t('governanceDemo.stage3Caption') }}</p>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.masking-stage {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.masking-panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.masking-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  background: $bg-secondary;
  border: 1px solid $border-light;
  border-radius: $radius-sm;
}

.panel-label {
  font-size: 12px;
  font-weight: 600;
  color: $text-secondary;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

.panel-text {
  margin: 0;
  padding: 10px;
  min-height: 80px;
  max-height: 160px;
  overflow: auto;
  font-family: $font-code;
  font-size: 12px;
  line-height: 1.5;
  color: $text-primary;
  background: $bg-card;
  border: 1px solid $border-light;
  border-radius: $radius-sm;
  white-space: pre-wrap;
  word-break: break-word;
}

.masking-caption {
  margin: 0;
  font-size: 12px;
  color: $text-muted;
  text-align: center;
}

:deep(.pseudonym-token) {
  display: inline-block;
  padding: 0 4px;
  color: $accent-primary;
  background: rgba(var(--accent-primary-rgb), 0.12);
  border-radius: $radius-sm;
  font-weight: 600;
}
</style>
