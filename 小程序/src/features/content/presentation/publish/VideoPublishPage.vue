<script setup lang="ts">
import { onHide, onShow } from '@dcloudio/uni-app'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  MP_MEDIA_PERMISSION_DENIED,
  MP_MEDIA_PRIVACY_DENIED,
  MpMediaError,
  chooseMpImages,
  chooseMpVideo,
} from '@/shared/platform/media'
import { openMpSetting, setMpUnloadAlert } from '@/shared/platform/navigation'

import LineIcon from '@/shared/ui/LineIcon.vue'

import MediaChoice from './MediaChoice.vue'
import PublishEditor from './PublishEditor.vue'
import VideoPreview from './VideoPreview.vue'

import { VideoPreparationSession, type PreparationProgress } from '../../application/video-preparation'
import {
  checkPickedVideo,
  checkPublishForm,
  describePublishFailure,
  PUBLISH_MAX_COVER_BYTES,
  PUBLISH_MAX_SECONDS,
  videoSubmissionLabel,
  wholeSeconds,
  type ContentVisibility,
  type PickedVideo,
} from '../../application/video-publish'
import { formatPlayerClock } from '../../application/video-view'
import type { VideoSubmissionApi } from '../../data/video-submission-api'

// 视频审核状态以投稿接口的返回值为准，上传完成不代表已经发布。
const props = defineProps<{
  api: VideoSubmissionApi
  accessToken: string
  cityCode: string
  cityName: string
  idempotencyKey: string
}>()

const emit = defineEmits<{
  back: []
  submitted: [toast: string]
  mine: []
  'pick-city': []
}>()

const visibility = ref<ContentVisibility>('PUBLIC')

const video = ref<PickedVideo | null>(null)
const preview = ref<InstanceType<typeof VideoPreview>>()
let visible = true
onShow(() => { visible = true })
onHide(() => {
  visible = false
  preview.value?.stopPlayback()
})
const selection = ref(0)
// undefined 表示还在提取，空字符串表示没有自动封面或用户已移除。
const frame = ref<string | undefined>('')
const customCover = ref('')
const coverPath = computed(() => customCover.value || frame.value)
const title = ref('')
const caption = ref('')
const busy = ref<'' | 'video' | 'process' | 'save' | 'cover' | 'submit'>('')
const progress = ref(0)
// 只在本次编辑内复用已完成的上传。提交重试应携带相同的素材地址和幂等键。
let session: VideoPreparationSession | undefined
const remote = ref(false)
const remotePoster = ref('')
const remotePath = ref('')
const previewStatus = ref('')
const previewProblem = ref('')
onBeforeUnmount(() => {
  // #ifdef MP-WEIXIN
  setMpUnloadAlert(false)
  // #endif
  session?.dispose()
  session = undefined
  releaseSelection()
})
// #ifdef MP-WEIXIN
watch(
  () => Boolean(video.value || title.value.trim() || customCover.value),
  (dirty) => { setMpUnloadAlert(dirty, '视频尚未发布，确定离开吗？') },
)
// #endif
let uploadedCover: string | null = null
const error = ref('')

const attempted = ref(false)
const validation = computed(() => attempted.value && !previewStatus.value && !previewProblem.value
  ? checkPublishForm({ video: video.value, title: title.value, caption: caption.value })
  : null)
const uploading = computed(() => busy.value === 'video' || busy.value === 'cover')
const busyText = computed(() => {
  if (busy.value === 'process') return '正在处理视频…'
  if (busy.value === 'save') return '正在保存视频…'
  if (!uploading.value) return '发布中…'
  const file = busy.value === 'video' ? '视频' : '封面'
  return progress.value === 100 ? file + '已上传 100%，正在保存…' : '正在上传' + file + ' ' + progress.value + '%'
})

async function uploadCover(path: string) {
  progress.value = 0
  busy.value = 'cover'
  const upload = (file: string) => props.api.upload(file, props.accessToken, percent => {
    if (busy.value === 'cover') progress.value = percent
  })
  // #ifdef APP-PLUS
  // App 的上传接口只接收文件路径。手选图片和 H5 无需落盘。
  if (path.startsWith('data:image/jpeg;')) {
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

function releaseSelection() {
  // #ifdef H5
  const url = video.value?.filePath
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
  // #endif
}

function resetSession() {
  session?.dispose()
  session = video.value ? new VideoPreparationSession(props.api, props.accessToken, video.value.filePath) : undefined
}

function handleExpired(failure: unknown) {
  if ((failure as { status?: number })?.status !== 404) return
  resetSession()
  if (remote.value) {
    remotePath.value = ''
    remotePoster.value = ''
    if (frame.value) frame.value = undefined
    previewProblem.value = '预览已过期，请重试'
  }
}

async function serverPreview() {
  if (!session || busy.value || previewStatus.value) return
  if (remote.value && remotePath.value) {
    preview.value?.stopPlayback()
    session.invalidatePlayback()
    previewProblem.value = '预览播放失败，请重试'
    remotePath.value = ''
    return
  }
  const active = session
  remote.value = true
  previewProblem.value = ''
  error.value = ''
  const update: PreparationProgress = (phase, percent) => {
    if (active !== session) return
    previewStatus.value = phase === 'upload' ? '正在上传视频 ' + percent + '%'
      : phase === 'process' ? '正在生成预览…' : '正在读取封面…'
  }
  try {
    const result = await active.preview(update)
    if (active !== session || !video.value) return
    video.value.durationSeconds = result.video.durationSeconds
    remotePoster.value = result.poster
    if (frame.value !== '') frame.value = result.poster
  } catch (failure) {
    if (active !== session) return
    previewProblem.value = describePublishFailure(failure)
    previewStatus.value = ''
    handleExpired(failure)
    return
  }
  if (active === session) previewStatus.value = ''
}

async function loadPlayback() {
  if (!session || busy.value || previewStatus.value) return
  const active = session
  previewStatus.value = '正在读取预览…'
  try {
    const path = await active.playback()
    if (active !== session) return
    remotePath.value = path
    previewStatus.value = ''
    await nextTick()
    if (active === session && visible) preview.value?.play()
  } catch (failure) {
    if (active !== session) return
    previewStatus.value = ''
    previewProblem.value = describePublishFailure(failure)
    handleExpired(failure)
  }
}

function toast(message: string): void {
  uni.showToast({ title: message, icon: 'none' })
}

function handleMediaError(err: unknown, mediaLabel: '视频' | '图片'): void {
  if (typeof console !== 'undefined') {
    console.warn('[publish] pick media failed', mediaLabel, err)
  }
  if (err instanceof MpMediaError && err.code === MP_MEDIA_PERMISSION_DENIED) {
    uni.showModal({
      title: `需要相册或相机权限`,
      content: `请在设置中开启权限后再选择${mediaLabel}`,
      confirmText: '去设置',
      success: (res) => {
        if (res.confirm) openMpSetting()
      },
    })
    return
  }
  if (err instanceof MpMediaError && err.code === MP_MEDIA_PRIVACY_DENIED) {
    toast(`请先同意隐私协议后再选择${mediaLabel}`)
    return
  }
  toast(`无法读取${mediaLabel}，请检查相册权限或更换${mediaLabel}`)
}

function pickVideo(): void {
  if (busy.value) return
  uni.hideToast()
  void chooseMpVideo({ sourceType: ['album', 'camera'], maxDuration: PUBLISH_MAX_SECONDS }).then(
    (result) => {
      if (!result) return
      const picked: PickedVideo = {
        filePath: result.path,
        durationSeconds: result.duration,
        sizeBytes: result.size ?? 0,
        width: result.width ?? 0,
        height: result.height ?? 0,
      }
      const problem = checkPickedVideo(picked, true)
      if (problem) {
        toast(problem)
        return
      }
      releaseSelection()
      video.value = picked
      selection.value++
      frame.value = undefined
      if (!customCover.value) uploadedCover = null
      resetSession()
      remote.value = false
      remotePath.value = ''
      remotePoster.value = ''
      previewStatus.value = ''
      previewProblem.value = ''
      error.value = ''
      if (!picked.durationSeconds || !Number.isFinite(picked.durationSeconds)) void serverPreview()
    },
    (err) => {
      handleMediaError(err, '视频')
    },
  )
}

function pickCover(): void {
  if (busy.value) return
  uni.hideToast()
  void chooseMpImages({ count: 1, photoUsage: 'cover', sourceType: ['album', 'camera'] }).then(
    (files) => {
      if (busy.value) return
      const file = files[0]
      if (!file) return
      if (file.size && file.size > PUBLISH_MAX_COVER_BYTES) {
        toast('封面不能超过 5MB')
        return
      }
      customCover.value = file.path
      uploadedCover = null
      error.value = ''
    },
    (err) => {
      handleMediaError(err, '图片')
    },
  )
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
  if (previewStatus.value) return toast('正在准备预览，请稍候')
  if (previewProblem.value) return serverPreview()
  attempted.value = true
  if (validation.value) return
  if (!props.cityCode) {
    toast('先在发现页选一个城市')
    return
  }
  if (!video.value || !session) return
  if (frame.value === undefined) {
    toast('正在提取封面，请稍后再发布')
    return
  }
  preview.value?.stopPlayback()
  error.value = ''
  try {
    busy.value = 'save'
    const chosen = coverPath.value
    const serverCover = remote.value && !customCover.value && !!chosen
    const prepared = await session.save((phase, percent) => {
      busy.value = phase === 'upload' ? 'video' : phase === 'process' ? 'process' : 'save'
      progress.value = percent ?? 0
    }, serverCover)
    if (chosen && !serverCover) uploadedCover ??= await uploadCover(chosen)
    busy.value = 'submit'
    const submission = await props.api.submit({
      cityCode: props.cityCode,
      title: title.value.trim(),
      caption: caption.value.trim() || null,
      videoUrl: prepared.videoUrl,
      coverUrl: serverCover ? prepared.coverUrl : uploadedCover,
      durationSeconds: prepared.durationSeconds,
      orientation: prepared.orientation,
      visibility: visibility.value,
    }, props.idempotencyKey, props.accessToken)
    // #ifdef MP-WEIXIN
    setMpUnloadAlert(false)
    // #endif
    emit('submitted', '视频' + videoSubmissionLabel(submission))
  } catch (failure) {
    handleExpired(failure)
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
    v-model:visibility="visibility"
    kind="video"
    :city="cityCode ? cityName || '当前城市' : ''"
    :pending="busy ? busyText : ''"
    :progress="uploading ? progress : undefined"
    :problem="validation || error"
    :retry="!!error && !validation"
    @back="emit('back')"
    @mine="emit('mine')"
    @pick-city="emit('pick-city')"
    @publish="submit"
  >
    <VideoPreview v-if="video" ref="preview" :key="selection + '-' + remote"
                  :path="remote ? remotePath : video.filePath" :remote="remote" :remote-poster="remotePoster"
                  :duration="video.durationSeconds > 0 ? formatPlayerClock(wholeSeconds(video.durationSeconds)) : ''"
                  :pending="previewStatus" :problem="previewProblem" :disabled="!!busy"
                  @replace="pickVideo" @frame="frame = $event" @fallback="serverPreview" @retry="serverPreview" @load="loadPlayback" />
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
        <image v-if="coverPath" class="preview" :src="coverPath" mode="aspectFill" lazy-load />
      </MediaChoice>
      <button role="button" v-if="coverPath" class="cover__remove" data-testid="video-publish-remove-cover"
              :aria-label="customCover && frame ? '恢复自动封面' : '去掉封面'" :disabled="!!busy"
              :tabindex="busy ? -1 : 0" @keydown.enter.space.prevent="removeCover" @click="removeCover">
        <LineIcon name="close" :size="16" color="#ffffff" />
      </button>
    </view>
    <template #photos>
      <text v-if="!video || remote" class="preview-note">{{ remote ? '仅你可预览，点击发布后才提交审核' : '本机无法预览时，将自动上传视频生成预览和封面' }}</text>
    </template>
  </PublishEditor>
</template>

<style scoped>
.preview-note { display: block; color: #71737b; font-size: 12px; margin-top: 9px; }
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
