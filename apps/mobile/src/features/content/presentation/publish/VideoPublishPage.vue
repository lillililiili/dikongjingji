<script setup lang="ts">
import { computed, ref } from 'vue'

import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

import {
  checkPickedVideo,
  checkPublishForm,
  describePublishFailure,
  orientationOf,
  PUBLISH_CAPTION_MAX,
  PUBLISH_MAX_COVER_BYTES,
  PUBLISH_MAX_SECONDS,
  PUBLISH_TITLE_MAX,
  wholeSeconds,
  type PickedVideo,
} from '../../application/video-publish'
import type { VideoSubmissionApi } from '../../data/video-submission-api'

// 发布视频（1.6.0）：选视频、可选封面、写标题和简介，提交后等平台审核，通过了才出现在发现页。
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
const coverPath = ref<string | null>(null)
const title = ref('')
const caption = ref('')
const busy = ref<'' | 'video' | 'cover' | 'submit'>('')
const error = ref('')

const titleCount = computed(() => Array.from(title.value.trim()).length)
const captionCount = computed(() => Array.from(caption.value.trim()).length)
const canSubmit = computed(() => !busy.value && Boolean(props.cityCode) && checkPublishForm({ video: video.value, title: title.value, caption: caption.value }) === null)
const busyText = computed(() => ({ video: '正在上传视频…', cover: '正在上传封面…', submit: '正在提交…', '': '' })[busy.value])

function toast(message: string): void {
  uni.showToast({ title: message, icon: 'none' })
}

function pickVideo(): void {
  if (busy.value) return
  uni.chooseVideo({
    sourceType: ['album', 'camera'],
    maxDuration: PUBLISH_MAX_SECONDS,
    compressed: false,
    success: (result) => {
      const picked: PickedVideo = {
        filePath: result.tempFilePath,
        durationSeconds: wholeSeconds(result.duration),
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
      error.value = ''
    },
  })
}

function pickCover(): void {
  if (busy.value) return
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
      coverPath.value = result.tempFilePaths[0] ?? null
    },
  })
}

function removeCover(): void {
  coverPath.value = null
}

async function submit(): Promise<void> {
  const problem = checkPublishForm({ video: video.value, title: title.value, caption: caption.value })
  if (problem) {
    toast(problem)
    return
  }
  if (!props.cityCode) {
    toast('先在发现页选一个城市')
    return
  }
  if (busy.value || !video.value) return
  error.value = ''
  try {
    busy.value = 'video'
    const videoUrl = await props.api.upload(video.value.filePath, props.accessToken)
    let coverUrl: string | null = null
    if (coverPath.value) {
      busy.value = 'cover'
      coverUrl = await props.api.upload(coverPath.value, props.accessToken)
    }
    busy.value = 'submit'
    await props.api.submit({
      cityCode: props.cityCode,
      title: title.value.trim(),
      caption: caption.value.trim() || null,
      videoUrl,
      coverUrl,
      durationSeconds: video.value.durationSeconds,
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
  <view class="publish" data-testid="video-publish">
    <AppPageHeader title="发布视频" test-id="video-publish" @back="emit('back')">
      <template #actions>
        <button class="publish__mine" data-testid="video-publish-mine" @click="emit('mine')">我的发布</button>
      </template>
    </AppPageHeader>

    <view class="publish__body">
      <view class="publish__media">
        <button
          class="publish__pick"
          :class="{ 'publish__pick--done': video }"
          data-testid="video-publish-pick"
          :disabled="!!busy"
          @click="pickVideo"
        >
          <video
            v-if="video"
            class="publish__preview"
            :src="video.filePath"
            :controls="false"
            :show-center-play-btn="false"
            object-fit="cover"
            muted
          />
          <view v-else class="publish__pick-empty">
            <LineIcon name="upload" :size="28" color="#3b6cf6" />
            <text class="publish__pick-text">选择视频</text>
            <text class="publish__pick-hint">MP4，3 秒到 5 分钟，不超过 50MB</text>
          </view>
          <text v-if="video" class="publish__pick-again">换一个 · {{ video.durationSeconds }} 秒</text>
        </button>

        <view class="publish__cover">
          <button
            v-if="!coverPath"
            class="publish__cover-pick"
            data-testid="video-publish-cover"
            :disabled="!!busy"
            @click="pickCover"
          >
            <LineIcon name="image" :size="22" color="#5b6475" />
            <text>封面（选填）</text>
          </button>
          <view v-else class="publish__cover-done">
            <image class="publish__cover-image" :src="coverPath" mode="aspectFill" />
            <button class="publish__cover-remove" aria-label="去掉封面" :disabled="!!busy" @click="removeCover">
              <LineIcon name="close" :size="14" color="#ffffff" />
            </button>
          </view>
        </view>
      </view>

      <view class="publish__field">
        <view class="publish__label">
          <text>标题</text>
          <text :class="['publish__count', { 'publish__count--over': titleCount > PUBLISH_TITLE_MAX }]">
            {{ titleCount }}/{{ PUBLISH_TITLE_MAX }}
          </text>
        </view>
        <input
          v-model="title"
          class="publish__input"
          data-testid="video-publish-title"
          placeholder="一句话说说这个视频"
          :maxlength="PUBLISH_TITLE_MAX + 10"
          :disabled="!!busy"
        />
      </view>

      <view class="publish__field">
        <view class="publish__label">
          <text>简介（选填）</text>
          <text :class="['publish__count', { 'publish__count--over': captionCount > PUBLISH_CAPTION_MAX }]">
            {{ captionCount }}/{{ PUBLISH_CAPTION_MAX }}
          </text>
        </view>
        <textarea
          v-model="caption"
          class="publish__textarea"
          data-testid="video-publish-caption"
          placeholder="补充点背景，别人更容易看懂"
          :maxlength="PUBLISH_CAPTION_MAX + 20"
          :disabled="!!busy"
        />
      </view>

      <view class="publish__city">
        <LineIcon name="location" :size="16" color="#5b6475" />
        <text v-if="cityCode">发布到 {{ cityName || '当前城市' }}</text>
        <text v-else class="publish__error">还没选城市，先回发现页选一个城市</text>
      </view>

      <view class="publish__note">
        <text>提交后平台会先审核，通过了才会出现在发现页。审核结果在“我的发布”里看。</text>
        <text>不要发广告、联系方式、别人的隐私和违法内容。</text>
      </view>

      <text v-if="error" class="publish__error" data-testid="video-publish-error">{{ error }}</text>
    </view>

    <view class="publish__bar">
      <button
        class="publish__submit"
        data-testid="video-publish-submit"
        :disabled="!canSubmit"
        @click="submit"
      >
        {{ busy ? busyText : '提交审核' }}
      </button>
    </view>
  </view>
</template>

<style scoped>
.publish {
  min-height: 100vh;
  padding-bottom: calc(88px + env(safe-area-inset-bottom));
  background: #f5f7fb;
}

.publish__mine {
  padding: 0 12px;
  color: #3b6cf6;
  font-size: 14px;
  line-height: 44px;
  background: transparent;
}

.publish__mine::after,
.publish__pick::after,
.publish__cover-pick::after,
.publish__cover-remove::after,
.publish__submit::after {
  border: none;
}

.publish__body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px;
}

.publish__media {
  display: flex;
  gap: 12px;
}

.publish__pick {
  position: relative;
  display: flex;
  flex: 1;
  height: 200px;
  padding: 0;
  overflow: hidden;
  align-items: center;
  justify-content: center;
  border: 1px dashed #b8c4dc;
  border-radius: 12px;
  background: #ffffff;
}

.publish__pick--done {
  border-style: solid;
  border-color: transparent;
  background: #101318;
}

.publish__pick-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.publish__pick-text {
  color: #202c42;
  font-size: 15px;
  font-weight: 600;
}

.publish__pick-hint {
  color: #8a929b;
  font-size: 12px;
}

.publish__preview {
  width: 100%;
  height: 100%;
}

.publish__pick-again {
  position: absolute;
  right: 8px;
  bottom: 8px;
  padding: 2px 8px;
  color: #ffffff;
  font-size: 12px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.55);
}

.publish__cover {
  width: 96px;
}

.publish__cover-pick {
  display: flex;
  width: 96px;
  height: 128px;
  padding: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #5b6475;
  font-size: 12px;
  border: 1px dashed #b8c4dc;
  border-radius: 12px;
  background: #ffffff;
}

.publish__cover-done {
  position: relative;
  width: 96px;
  height: 128px;
  overflow: hidden;
  border-radius: 12px;
}

.publish__cover-image {
  width: 100%;
  height: 100%;
}

.publish__cover-remove {
  position: absolute;
  top: 4px;
  right: 4px;
  display: flex;
  width: 24px;
  height: 24px;
  padding: 0;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.55);
}

.publish__field {
  padding: 12px 14px;
  border-radius: 12px;
  background: #ffffff;
}

.publish__label {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
  color: #202c42;
  font-size: 14px;
  font-weight: 600;
}

.publish__count {
  color: #8a929b;
  font-size: 12px;
  font-weight: 400;
}

.publish__count--over {
  color: #e5484d;
}

.publish__input {
  height: 40px;
  color: #202c42;
  font-size: 15px;
}

.publish__textarea {
  width: 100%;
  height: 96px;
  color: #202c42;
  font-size: 15px;
}

.publish__city {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #5b6475;
  font-size: 13px;
}

.publish__note {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: #8a929b;
  font-size: 12px;
  line-height: 18px;
}

.publish__error {
  color: #e5484d;
  font-size: 13px;
}

.publish__bar {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  background: #ffffff;
  box-shadow: 0 -1px 0 #eef0f4;
}

.publish__submit {
  height: 46px;
  color: #ffffff;
  font-size: 16px;
  font-weight: 600;
  line-height: 46px;
  border-radius: 23px;
  background: #3b6cf6;
}

.publish__submit[disabled] {
  color: #ffffff;
  background: #b5c6f5;
}
</style>
