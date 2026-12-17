<script setup lang="ts">
import { onHide } from '@dcloudio/uni-app'
import { computed, ref } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import MediaChoice from './MediaChoice.vue'
import PublishEditor from './PublishEditor.vue'
import VideoPreview from './VideoPreview.vue'

import {
  checkPickedVideo,
  checkPublishForm,
  describePublishFailure,
  orientationOf,
  PUBLISH_MAX_COVER_BYTES,
  PUBLISH_MAX_SECONDS,
  wholeSeconds,
  type PickedVideo,
} from '../../application/video-publish'
import { formatPlayerClock } from '../../application/video-view'
import type { VideoSubmissionApi } from '../../data/video-submission-api'

// 发布视频（1.7.0）：选视频、可选封面、写标题和简介，提交后等平台审核，通过了才出现在发现页。
const props = defineProps<{
  api: VideoSubmissionApi
  accessToken: string
  cityCode: string
  cityName: string
  idempotencyKey: string
}>()

const emit = defineEmits<{
  back: []
  submitted: []
  mine: []
}>()

const video = ref<PickedVideo | null>(null)
const preview = ref<InstanceType<typeof VideoPreview>>()
onHide(() => preview.value?.stopPlayback())
const selection = ref(0)
// undefined 表示还在提取，空字符串表示没有自动封面或用户已移除。
const frame = ref<string | undefined>('')
const customCover = ref('')
const coverPath = computed(() => customCover.value || frame.value)
const title = ref('')
const caption = ref('')
const busy = ref<'' | 'video' | 'cover' | 'submit'>('')
const progress = ref(0)
// 只在本次编辑内复用已完成的上传。提交重试应携带相同的素材地址和幂等键。
let uploadedVideo: string | null = null
let uploadedCover: string | null = null
const error = ref('')

const attempted = ref(false)
const validation = computed(() => attempted.value
  ? checkPublishForm({ video: video.value, title: title.value, caption: caption.value })
  : null)
const uploading = computed(() => busy.value === 'video' || busy.value === 'cover')
const busyText = computed(() => {
  if (!uploading.value) return '发布中…'
  const file = busy.value === 'video' ? '视频' : '封面'
  return progress.value === 100 ? file + '已上传 100%，正在保存…' : '正在上传' + file + ' ' + progress.value + '%'
})

async function uploadFile(kind: 'video' | 'cover', path: string) {
  progress.value = 0
  busy.value = kind
  const upload = (file: string) => props.api.upload(file, props.accessToken, percent => {
    if (busy.value === kind) progress.value = percent
  })
  // #ifdef APP-PLUS
  // App 的上传接口只接收文件路径。手选图片和 H5 无需落盘。
  if (kind === 'cover' && path.startsWith('data:image/jpeg;')) {
    const Bitmap = plus.nativeObj.Bitmap
    if (!Bitmap) throw new Error('设备无法生成封面')
    const bitmap = new Bitmap()
    const temp = '_doc/video-cover-' + props.idempotencyKey + '-' + Date.now() + '.jpg'
    try {
      await new Promise<void>((resolve, reject) => bitmap.loadBase64Data(path, resolve, reject))
      await new Promise<void>((resolve, reject) => bitmap.save(temp, { overwrite: true, quality: 90 }, () => resolve(), reject))
      return await upload(temp)
    } finally {
      bitmap.clear()
      plus.io.resolveLocalFileSystemURL(temp, file => file.remove())
    }
  }
  // #endif
  return upload(path)
}

function toast(message: string): void {
  uni.showToast({ title: message, icon: 'none' })
}

function pickVideo(): void {
  if (busy.value) return
  uni.hideToast()
  uni.chooseVideo({
    sourceType: ['album', 'camera'],
    maxDuration: PUBLISH_MAX_SECONDS,
    compressed: false,
    success: (result) => {
      const picked: PickedVideo = {
        filePath: result.tempFilePath,
        durationSeconds: result.duration,
        sizeBytes: result.size ?? 0,
        width: result.width ?? 0,
        height: result.height ?? 0,
      }
      const problem = checkPickedVideo(picked)
      if (problem) {
        toast(problem)
        return
      }
      video.value = picked
      selection.value++
      frame.value = undefined
      if (!customCover.value) uploadedCover = null
      uploadedVideo = null
      error.value = ''
    },
    fail: failure => {
      if (!/cancel|取消/i.test(failure.errMsg)) toast('无法读取视频，请检查相册权限或更换视频')
    },
  })
}

function pickCover(): void {
  if (busy.value) return
  uni.hideToast()
  uni.chooseImage({
    count: 1,
    sizeType: ['compressed'],
    sourceType: ['album', 'camera'],
    success: (result) => {
      const file = Array.isArray(result.tempFiles) ? result.tempFiles[0] as { path?: string; size?: number } : null
      if (file?.size && file.size > PUBLISH_MAX_COVER_BYTES) {
        toast('封面不能超过 5MB')
        return
      }
      customCover.value = result.tempFilePaths[0] ?? ''
      uploadedCover = null
      error.value = ''
    },
  })
}

function removeCover(): void {
  if (busy.value) return
  if (customCover.value) customCover.value = ''
  else frame.value = ''
  uploadedCover = null
  error.value = ''
}

async function submit(): Promise<void> {
  if (busy.value) return
  attempted.value = true
  if (validation.value) return
  if (!props.cityCode) {
    toast('先在发现页选一个城市')
    return
  }
  if (!video.value) return
  if (coverPath.value === undefined) {
    toast('正在提取封面，请稍后再发布')
    return
  }
  preview.value?.stopPlayback()
  error.value = ''
  try {
    uploadedVideo ??= await uploadFile('video', video.value.filePath)
    if (coverPath.value) uploadedCover ??= await uploadFile('cover', coverPath.value)
    busy.value = 'submit'
    await props.api.submit({
      cityCode: props.cityCode,
      title: title.value.trim(),
      caption: caption.value.trim() || null,
      videoUrl: uploadedVideo,
      coverUrl: uploadedCover,
      durationSeconds: wholeSeconds(video.value.durationSeconds),
      orientation: orientationOf(video.value.width, video.value.height),
    }, props.idempotencyKey, props.accessToken)
    emit('submitted')
  } catch (failure) {
    error.value = describePublishFailure(failure)
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <PublishEditor
    v-model:title="title"
    v-model:body="caption"
    kind="video"
    :city="cityCode ? cityName || '当前城市' : ''"
    :pending="busy ? busyText : ''"
    :progress="uploading ? progress : undefined"
    :problem="validation || error"
    :retry="!!error && !validation"
    @back="emit('back')"
    @mine="emit('mine')"
    @publish="submit"
  >
    <VideoPreview v-if="video" ref="preview" :key="selection" :path="video.filePath" :duration="formatPlayerClock(wholeSeconds(video.durationSeconds))"
                  :disabled="!!busy" @replace="pickVideo" @frame="frame = $event" />
    <MediaChoice
      v-else
      kind="video"
      test-id="video-publish-pick"
      label="选择视频"
      :hint="'3 秒至 5 分钟\nMP4 / MOV · 最大 300 MB'"
      :disabled="!!busy"
      :tabindex="busy ? -1 : 0"
      @keydown.enter.space.prevent="pickVideo"
      @pick="pickVideo"
    />
    <view class="cover">
      <MediaChoice
        kind="extra"
        test-id="video-publish-cover"
        label="视频封面"
        :hint="'选填\n最大 5 MB'"
        :selected="coverPath ? '更换封面' : ''"
        :disabled="!!busy"
        :tabindex="busy ? -1 : 0"
        @keydown.enter.space.prevent="pickCover"
        @pick="pickCover"
      >
        <image v-if="coverPath" class="preview" :src="coverPath" mode="aspectFill" />
      </MediaChoice>
      <button role="button" v-if="coverPath" class="cover__remove" data-testid="video-publish-remove-cover"
              :aria-label="customCover && frame ? '恢复自动封面' : '去掉封面'" :disabled="!!busy"
              :tabindex="busy ? -1 : 0" @keydown.enter.space.prevent="removeCover" @click="removeCover">
        <LineIcon name="close" :size="16" color="#ffffff" />
      </button>
    </view>
  </PublishEditor>
</template>

<style scoped>
.cover { position: relative; display: flex; flex: 1; min-width: 0; }
.preview { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.cover__remove {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  top: 0;
  right: 0;
  width: 44px;
  height: 44px;
  padding: 0;
  background: transparent;
}
.cover__remove[disabled] { background: transparent; }
.cover__remove :deep(.line-icon) { padding: 4px; background: rgba(20, 20, 24, .68); border-radius: 50%; }
.cover__remove::after { border: none; }
</style>
