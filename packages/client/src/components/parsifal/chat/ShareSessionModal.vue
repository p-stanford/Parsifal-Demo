<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NInput, NModal, useMessage } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { shareSession, unshareSession } from '@/api/parsifal/sessions'
import { copyToClipboard } from '@/utils/clipboard'

const props = defineProps<{
  show: boolean
  sessionId: string | null
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
}>()

const { t } = useI18n()
const message = useMessage()
const router = useRouter()

const isPublic = ref(false)
const loading = ref(false)
const copying = ref(false)
const stopping = ref(false)

const shareUrl = computed(() => {
  if (!props.sessionId) return ''
  const href = router.resolve({
    name: 'parsifal.session',
    params: { sessionId: props.sessionId },
  }).href
  return `${window.location.origin}${window.location.pathname}${href}`
})

async function makePublic() {
  if (!props.sessionId) return
  loading.value = true
  try {
    const result = await shareSession(props.sessionId)
    isPublic.value = result.isPublic
  } catch (err) {
    message.error(err instanceof Error ? err.message : t('chat.share.failed'))
    isPublic.value = false
  } finally {
    loading.value = false
  }
}

async function copyLink() {
  if (!shareUrl.value) return
  copying.value = true
  try {
    const ok = await copyToClipboard(shareUrl.value)
    message.success(ok ? t('chat.share.linkCopied') : t('chat.share.failed'))
  } catch (err) {
    message.error(err instanceof Error ? err.message : t('chat.share.failed'))
  } finally {
    copying.value = false
  }
}

async function stopSharing() {
  if (!props.sessionId) return
  stopping.value = true
  try {
    const result = await unshareSession(props.sessionId)
    isPublic.value = result.isPublic
    message.success(t('chat.share.success'))
    emit('update:show', false)
  } catch (err) {
    message.error(err instanceof Error ? err.message : t('chat.share.failed'))
  } finally {
    stopping.value = false
  }
}

watch(() => props.show, (visible) => {
  if (visible) {
    isPublic.value = false
    void makePublic()
  }
})
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="t('chat.share.title')"
    :style="{ width: 'min(420px, calc(100vw - 32px))' }"
    :mask-closable="!loading && !copying && !stopping"
    @update:show="$emit('update:show', $event)"
  >
    <div class="share-session-modal">
      <p class="share-hint">
        {{ t('chat.share.shareLink') }}
      </p>
      <div class="share-link-field">
        <NInput
          :value="shareUrl"
          readonly
          :loading="loading"
          :disabled="loading"
          :placeholder="t('chat.share.shareLink')"
        />
        <NButton
          type="primary"
          :loading="copying"
          :disabled="loading || !shareUrl"
          @click="copyLink"
        >
          {{ t('chat.share.copyLink') }}
        </NButton>
      </div>
      <div class="share-actions">
        <NButton
          :disabled="copying || stopping"
          @click="$emit('update:show', false)"
        >
          {{ t('common.cancel') }}
        </NButton>
        <NButton
          :loading="stopping"
          :disabled="copying || stopping || loading || !isPublic"
          @click="stopSharing"
        >
          {{ t('chat.share.stopSharing') }}
        </NButton>
      </div>
    </div>
  </NModal>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.share-session-modal {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.share-hint {
  margin: 0;
  font-size: 13px;
  color: $text-muted;
}

.share-link-field {
  display: flex;
  gap: 8px;

  .n-input {
    flex: 1 1 auto;
  }
}

.share-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
</style>
