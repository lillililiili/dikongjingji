<script setup lang="ts">
import { onLoad, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'
import { EXPERIENCE_PREVIEW_ENABLED } from '@/features/experience/application/experience-preview'
import { experienceApi } from '@/features/experience/data/experience-api-client'
import type { ExperienceItemDetail } from '@/features/experience/domain/experience-record'
import OnlineExperienceUnavailable from '@/features/experience/presentation/shared/OnlineExperienceUnavailable.vue'
import { ApiRequestError } from '@/shared/http/public-api-request'

const id = ref('')
const item = ref<ExperienceItemDetail | null>(null)
const state = ref<'loading' | 'unavailable' | 'error' | 'ready'>('loading')
const playbackError = ref(false)
const activated = ref(false)
let revision = 0
async function load(): Promise<void> {
  if (!EXPERIENCE_PREVIEW_ENABLED) return
  const request = ++revision
  item.value = null
  playbackError.value = false
  activated.value = false
  if (!id.value) {
    state.value = 'unavailable'
    return
  }
  state.value = 'loading'
  try {
    const result = await experienceApi.loadExperienceItem(id.value)
    if (request !== revision) return
    if (result.type === 'RECORDED_DEMO' && result.videoUrl) item.value = result
    state.value = item.value ? 'ready' : 'unavailable'
  } catch (error) {
    if (request === revision) state.value = error instanceof ApiRequestError && error.status === 404 ? 'unavailable' : 'error'
  }
}
onLoad(query => { id.value = typeof query?.experienceId === 'string' ? query.experienceId : '' })
onShow(load)
</script>

<template>
  <OnlineExperienceUnavailable v-if="!EXPERIENCE_PREVIEW_ENABLED" />
  <view v-else class="recorded" data-testid="recorded-page">
    <text v-if="state === 'loading'">正在加载录播…</text>
    <text v-else-if="state === 'unavailable'">该录播项目暂不可用</text>
    <view v-else-if="state === 'error'" class="empty" role="alert">
      <text>录播内容加载失败</text>
      <button size="mini" role="button" @click="load">重新加载</button>
    </view>
    <view v-else-if="item">
      <video
        v-if="activated && item.videoUrl && !playbackError"
        class="player"
        data-testid="recorded-video"
        autoplay
        controls
        :src="item.videoUrl"
        :poster="item.coverImage?.url"
        @error="playbackError = true"
      />
      <button
        v-else-if="item.videoUrl && !playbackError"
        class="cover"
        data-testid="recorded-cover-play"
        aria-label="播放录播视频"
        @click="activated = true"
      >
        <image v-if="item.coverImage?.url" class="cover__img" :src="item.coverImage.url" mode="aspectFill" lazy-load />
        <view class="cover__mask">
          <view class="cover__play"><text class="cover__triangle" /></view>
          <text class="cover__hint">点击播放</text>
        </view>
      </button>
      <view v-else class="empty" role="alert">
        <text>视频播放失败</text>
        <button size="mini" role="button" @click="load">重试播放</button>
      </view>
      <text class="title">{{ item.title }}</text>
      <text v-if="item.summary" class="summary">{{ item.summary }}</text>
    </view>
  </view>
</template>
<style scoped>
.recorded { padding: 28rpx; color:#233249; }
.player,.empty,.cover { width:100%; aspect-ratio:16/9; height:auto; border-radius:16rpx; overflow:hidden; }
.cover { position:relative; display:block; margin:0; padding:0; border:0; background:#1c2536; }
.cover::after { border:0; }
.cover__img { width:100%; height:100%; display:block; }
.cover__mask { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12rpx; background:rgba(0,0,0,0.32); }
.cover__play { width:96rpx; height:96rpx; border-radius:50%; background:rgba(0,0,0,0.5); display:flex; align-items:center; justify-content:center; }
.cover__triangle { width:0; height:0; margin-left:8rpx; border-style:solid; border-width:18rpx 0 18rpx 30rpx; border-color:transparent transparent transparent #fff; }
.cover__hint { color:#fff; font-size:26rpx; line-height:36rpx; }
.empty { background:#eef2f7; display:flex; align-items:center; justify-content:center; flex-direction:column; color:#526275; }
.title,.summary { display:block; margin-top:24rpx; }
.title { font-size:38rpx; font-weight:650; }
.summary { line-height:1.65; }
</style>
