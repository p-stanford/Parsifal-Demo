<script setup lang="ts">
import { computed, h } from 'vue'
import { useI18n } from 'vue-i18n'
import { NDataTable, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import type { AuditRow, ChainResult } from '@/api/parsifal/governance'

const props = defineProps<{
  audit: AuditRow[]
  chain: ChainResult
}>()

const { t } = useI18n()

function shortHash(hash: string): string {
  return hash ? `${hash.slice(0, 8)}…` : '-'
}

function shortPayload(payload: unknown): string {
  if (payload === null || payload === undefined) return '-'
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
  return text.length > 80 ? `${text.slice(0, 80)}…` : text
}

const columns = computed<DataTableColumns<AuditRow>>(() => [
  {
    title: t('governanceDemo.stage5Seq'),
    key: 'seq',
    width: 70,
    align: 'center',
  },
  {
    title: t('governanceDemo.stage5Kind'),
    key: 'kind',
    width: 110,
  },
  {
    title: t('governanceDemo.stage5Tool'),
    key: 'tool_name',
    width: 130,
  },
  {
    title: t('governanceDemo.stage5Payload'),
    key: 'payload',
    ellipsis: {
      tooltip: true,
    },
    render(row) {
      return shortPayload(row.payload)
    },
  },
  {
    title: t('governanceDemo.stage5PrevHash'),
    key: 'prev_hash',
    width: 110,
    render(row) {
      return shortHash(row.prev_hash)
    },
  },
  {
    title: t('governanceDemo.stage5Hash'),
    key: 'hash',
    width: 110,
    render(row) {
      return h(NTag, { type: 'default', size: 'tiny', bordered: false }, {
        default: () => shortHash(row.hash),
      })
    },
  },
])

function rowClassName(row: AuditRow): string {
  const classes = ['audit-row']
  if (!props.chain.ok && props.chain.brokenAtSeq === row.seq) {
    classes.push('audit-row-broken')
  }
  return classes.join(' ')
}
</script>

<template>
  <NDataTable
    :columns="columns"
    :data="audit"
    :bordered="false"
    :single-line="false"
    size="small"
    :pagination="false"
    :max-height="320"
    :row-class-name="rowClassName"
  />
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

:deep(.audit-row-broken td) {
  color: $error !important;
  background: rgba(var(--error-rgb), 0.08) !important;
}
</style>
