<script setup lang="ts">
import { NText, NUpload, NUploadDragger } from 'naive-ui'
import type { UploadFileInfo } from 'naive-ui'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  loading: boolean
}>()

const emit = defineEmits<{
  (e: 'upload', file: File): void
}>()

const ACCEPT_TYPES = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.gif,.webp,.tiff,.bmp'

function handleChange(data: { file: UploadFileInfo; fileList: UploadFileInfo[] }) {
  const first = data.fileList.find((f: UploadFileInfo) => f.file != null)
  if (first?.file) {
    emit('upload', first.file)
  }
}
</script>

<template>
  <NUpload
    :max="1"
    :accept="ACCEPT_TYPES"
    :default-upload="false"
    :disabled="props.loading"
    @change="handleChange"
  >
    <NUploadDragger class="upload-dragger">
      <div class="upload-content">
        <NText class="upload-title">{{ t('governanceDemo.upload.dropzoneTitle') }}</NText>
        <NText depth="3" class="upload-hint">{{ t('governanceDemo.upload.dropzoneHint') }}</NText>
      </div>
    </NUploadDragger>
  </NUpload>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;

.upload-dragger {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 140px;
  padding: 24px;
  background: $bg-secondary;
  border: 1px dashed $border-color;
  border-radius: $radius-md;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;

  &:hover {
    border-color: $text-secondary;
    background: $bg-card-hover;
  }
}

.upload-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}

.upload-title {
  font-size: 14px;
  font-weight: 500;
  color: $text-primary;
}

.upload-hint {
  font-size: 12px;
  color: $text-secondary;
}
</style>
