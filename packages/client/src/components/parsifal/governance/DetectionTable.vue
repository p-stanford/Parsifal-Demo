<script setup lang="ts">
import { computed, h } from 'vue'
import { useI18n } from 'vue-i18n'
import { NDataTable, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import type { Detection } from '@/api/parsifal/governance'

const props = defineProps<{
  detections: Detection[]
}>()

const { t } = useI18n()

const sourceOrder = ['dictionary', 'regex', 'privacy-filter'] as const

const sortedDetections = computed(() => {
  return [...props.detections].sort((a, b) => {
    const ai = sourceOrder.indexOf(a.source)
    const bi = sourceOrder.indexOf(b.source)
    if (ai !== bi) return ai - bi
    return a.kind.localeCompare(b.kind)
  })
})

function sourceType(source: Detection['source']) {
  switch (source) {
    case 'dictionary':
      return 'info'
    case 'regex':
      return 'warning'
    case 'privacy-filter':
      return 'success'
    default:
      return 'default'
  }
}

function sourceLabel(source: Detection['source']) {
  switch (source) {
    case 'dictionary':
      return t('governanceDemo.sourceDictionary')
    case 'regex':
      return t('governanceDemo.sourceRegex')
    case 'privacy-filter':
      return t('governanceDemo.sourcePrivacyFilter')
    default:
      return source
  }
}

const columns = computed<DataTableColumns<Detection>>(() => [
  {
    title: t('governanceDemo.stage2Source'),
    key: 'source',
    width: 140,
    render(row) {
      return h(NTag, { type: sourceType(row.source), bordered: false, size: 'small' }, {
        default: () => sourceLabel(row.source),
      })
    },
  },
  {
    title: t('governanceDemo.stage2Kind'),
    key: 'kind',
    width: 120,
  },
  {
    title: t('governanceDemo.stage2Real'),
    key: 'real',
    ellipsis: {
      tooltip: true,
    },
  },
  {
    title: t('governanceDemo.stage2Pseudonym'),
    key: 'pseudonym',
    width: 160,
  },
  {
    title: t('governanceDemo.stage2Occurrences'),
    key: 'occurrences',
    width: 110,
    align: 'center',
  },
])
</script>

<template>
  <NDataTable
    :columns="columns"
    :data="sortedDetections"
    :bordered="false"
    :single-line="false"
    size="small"
    :pagination="false"
    :max-height="280"
  />
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;
</style>
