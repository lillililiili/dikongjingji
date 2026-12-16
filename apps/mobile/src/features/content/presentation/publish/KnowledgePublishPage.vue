<script setup lang="ts">
import { computed, ref } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import MediaChoice from './MediaChoice.vue'
import PublishEditor from './PublishEditor.vue'
import type { knowledgeSubmissionApi } from '../../data/knowledge-submission-api'
import type { VideoSubmissionApi } from '../../data/video-submission-api'
import { PUBLISH_MAX_COVER_BYTES } from '../../application/video-publish'
import {
  knowledgeFailure, knowledgeProblem, MAX_KNOWLEDGE_IMAGES,
} from '../../application/knowledge-publish'

const props = defineProps<{
  submit: typeof knowledgeSubmissionApi.submit
  upload: VideoSubmissionApi['upload']
  accessToken: string
  idempotencyKey: string
  cityCode: string
  cityName: string
}>()
const emit = defineEmits<{ back: []; submitted: []; mine: [] }>()
const title = ref('')
const body = ref('')
const cover = ref('')
const photos = ref<string[]>([])
const failure = ref('')
const attempted = ref(false)
const validation = computed(() => attempted.value
  ? knowledgeProblem(props.cityCode, title.value, cover.value, body.value, photos.value.length)
  : null)
const progress = ref('')
const busy = computed(() => !!progress.value)
const uploaded = new Map<string, string>()

function pick(isCover: boolean) {
  if (busy.value) return
  const count = isCover ? 1 : MAX_KNOWLEDGE_IMAGES - photos.value.length
  if (count <= 0) return
  uni.chooseImage({
    count,
    sizeType: ['compressed'],
    sourceType: ['album', 'camera'],
    success: (result) => {
      if (busy.value) return
      const files = Array.isArray(result.tempFiles) ? result.tempFiles : []
      if (files.some(file => file.size > PUBLISH_MAX_COVER_BYTES)) {
        failure.value = '每张图片不能超过 5 MB'
        return
      }
      const paths = result.tempFilePaths.slice(0, count)
      if (isCover) cover.value = paths[0] || cover.value
      else photos.value = [...new Set([...photos.value, ...paths])]
      failure.value = ''
    },
  })
}

async function publish() {
  if (busy.value) return
  const draft = { cityCode: props.cityCode, title: title.value.trim(), body: body.value.trim() }
  attempted.value = true
  if (validation.value) return
  failure.value = ''
  const paths = [cover.value, ...photos.value]
  try {
    // 重试时复用已上传的图片，顺序和同一个幂等键都保持不变。
    const urls: string[] = []
    for (const [index, path] of paths.entries()) {
      progress.value = '上传图片 ' + (index + 1) + '/' + paths.length
      const url = uploaded.get(path) || await props.upload(path, props.accessToken)
      uploaded.set(path, url)
      urls.push(url)
    }
    progress.value = '发布中…'
    await props.submit({ ...draft, coverUrl: urls[0]!, imageUrls: urls.slice(1) }, props.idempotencyKey, props.accessToken)
    emit('submitted')
  } catch (error) {
    failure.value = knowledgeFailure(error)
    progress.value = ''
  }
}
</script>

<template>
  <PublishEditor
    v-model:title="title"
    v-model:body="body"
    kind="knowledge"
    :city="cityCode ? cityName || '当前城市' : ''"
    :pending="progress"
    :problem="failure || validation || ''"
    :retry="!!failure && !validation"
    @back="emit('back')"
    @mine="emit('mine')"
    @publish="publish"
  >
    <MediaChoice
      kind="cover"
      test-id="knowledge-cover"
      label="添加封面"
      :hint="'JPG / PNG / WebP\n每张最大 5 MB'"
      :selected="cover ? '更换封面' : ''"
      :disabled="busy"
      @pick="pick(true)"
    >
      <image v-if="cover" class="cover" :src="cover" mode="aspectFill" />
    </MediaChoice>
    <MediaChoice
      kind="extra"
      test-id="knowledge-add"
      :label="photos.length === MAX_KNOWLEDGE_IMAGES ? '配图已满' : '正文配图'"
      :hint="'选填 · ' + photos.length + '/' + MAX_KNOWLEDGE_IMAGES + '\n展示在文末'"
      :disabled="busy || photos.length >= MAX_KNOWLEDGE_IMAGES"
      @pick="pick(false)"
    />
    <template #photos>
      <view v-if="photos.length" class="photos">
        <view v-for="(path, index) in photos" :key="path" class="photo">
          <image :src="path" mode="aspectFill" />
          <button role="button" :aria-label="'删除配图 ' + (index + 1)" :disabled="busy" @click="photos.splice(index, 1)">
            <LineIcon name="close" :size="15" color="#fff" />
          </button>
        </view>
      </view>
    </template>
  </PublishEditor>
</template>

<style scoped>
.cover { position: absolute; inset: 0; width: 100%; height: 100%; }
.photos { margin-top: 12px; display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.photo { position: relative; padding-bottom: 100%; }
.photo > image { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 10px; }
.photo button {
  position: absolute;
  top: 0;
  right: 0;
  display: flex;
  justify-content: flex-end;
  align-items: flex-start;
  width: 44px;
  height: 44px;
  padding: 0;
  background: transparent;
  border-radius: 0 10px 0 0;
}
.photo button[disabled] { background: transparent; }
.photo button::after { border: none; }
.photo button :deep(.line-icon) { padding: 4px; background: rgba(20, 20, 24, .68); border-bottom-left-radius: 10px; }
</style>
