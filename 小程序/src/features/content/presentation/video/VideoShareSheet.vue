<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import {
  buildVideoShareText,
  visibleVideoShareChannels,
  type VideoShareChannel,
} from '../../application/video-share'
import {
  currentSharePlatform,
  runVideoShare,
  type VideoShareTarget,
} from './video-share-runtime'

// 视频的分享面板（淘宝式，契约 1.5.0）：上面是视频和它的口令，下面一排渠道：微信好友、朋友圈、QQ、复制口令、
// 复制链接，App 里再多一个“更多”（系统分享）。口令打开时向服务端要，同一条视频总是同一个。
const props = defineProps<{
  target: VideoShareTarget | null
  loadShareCode: (videoId: string) => Promise<string>
}>()
const emit = defineEmits<{ close: [] }>()

const ICONS: Record<VideoShareChannel, { glyph: string; color: string }> = {
  WECHAT_SESSION: { glyph: '微', color: '#07c160' },
  WECHAT_TIMELINE: { glyph: '圈', color: '#07c160' },
  QQ: { glyph: 'Q', color: '#12b7f5' },
  COPY_CODE: { glyph: '¥', color: '#ff6a00' },
  COPY_LINK: { glyph: '链', color: '#5d6675' },
  SYSTEM: { glyph: '⋯', color: '#5d6675' },
}

const channels = visibleVideoShareChannels(currentSharePlatform())
const code = ref<string | null>(null)
const status = ref<'loading' | 'ready' | 'error'>('loading')
const busy = ref(false)
let loadedFor = ''
let generation = 0

async function load(videoId: string): Promise<void> {
  const mine = ++generation
  status.value = 'loading'
  code.value = null
  try {
    const loaded = await props.loadShareCode(videoId)
    if (mine !== generation) return
    code.value = loaded
    loadedFor = videoId
    status.value = 'ready'
  } catch {
    if (mine === generation) status.value = 'error'
  }
}

watch(() => props.target?.videoId ?? null, (videoId) => {
  if (videoId && (videoId !== loadedFor || status.value === 'error')) void load(videoId)
}, { immediate: true })

const text = computed(() => (props.target && code.value
  ? buildVideoShareText(props.target.title, code.value, props.target.link)
  : ''))

async function choose(channel: VideoShareChannel): Promise<void> {
  const target = props.target
  if (!target || busy.value) return
  // 复制链接不用等口令。
  if (channel !== 'COPY_LINK' && status.value !== 'ready') return
  busy.value = true
  try {
    if (await runVideoShare(channel, target, text.value)) emit('close')
  } finally {
    busy.value = false
  }
}

function retry(): void {
  if (props.target) void load(props.target.videoId)
}
</script>

<template>
  <template v-if="target">
    <view class="video-share__mask" aria-label="关闭" data-testid="share-mask" @click="emit('close')" />
    <view class="video-share" role="dialog" aria-label="分享给朋友" data-testid="video-share-sheet" :data-code="code ?? ''">
      <view class="video-share__head">
        <text class="video-share__heading">分享给朋友</text>
        <button class="video-share__x" aria-label="关闭" data-testid="video-share-x" @click="emit('close')">
          <LineIcon d="M6 6l12 12M18 6L6 18" :size="18" color="#8a93a3" :stroke-width="2" />
        </button>
      </view>
      <view class="video-share__item">
        <image v-if="target.imageUrl" class="video-share__image" :src="target.imageUrl" mode="aspectFill" lazy-load />
        <view v-else class="video-share__image" />
        <view class="video-share__copy">
          <text class="video-share__title">{{ target.title }}</text>
          <text v-if="status === 'ready'" class="video-share__code" data-testid="video-share-code">口令 ¥{{ code }}¥</text>
          <text v-else-if="status === 'loading'" class="video-share__muted">正在生成口令…</text>
          <text v-else class="video-share__error" data-testid="video-share-error" @click="retry">口令没有生成，点这里再试</text>
        </view>
      </view>
      <view class="video-share__channels">
        <!-- #ifdef MP-WEIXIN -->
        <button
          class="video-share__channel video-share__channel-btn"
          open-type="share"
          aria-label="微信好友"
          data-testid="video-share-wechat-session"
          @click="emit('close')"
        >
          <view class="video-share__icon" style="background: #07c160">
            <text class="video-share__glyph">微</text>
          </view>
          <text class="video-share__label">微信好友</text>
        </button>
        <view
          class="video-share__channel"
          :class="{ 'video-share__channel--waiting': status !== 'ready' }"
          role="button"
          aria-label="复制口令"
          data-testid="video-share-copy-code"
          @click="choose('COPY_CODE')"
        >
          <view class="video-share__icon" style="background: #ff6a00">
            <text class="video-share__glyph">¥</text>
          </view>
          <text class="video-share__label">复制口令</text>
        </view>
        <view
          class="video-share__channel"
          role="button"
          aria-label="复制链接"
          data-testid="video-share-copy-link"
          @click="choose('COPY_LINK')"
        >
          <view class="video-share__icon" style="background: #5d6675">
            <text class="video-share__glyph">链</text>
          </view>
          <text class="video-share__label">复制链接</text>
        </view>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view
          v-for="option in channels"
          :key="option.channel"
          class="video-share__channel"
          :class="{ 'video-share__channel--waiting': option.channel !== 'COPY_LINK' && status !== 'ready' }"
          role="button"
          :aria-label="option.label"
          :data-testid="`video-share-${option.channel.toLowerCase().replace('_', '-')}`"
          @click="choose(option.channel)"
        >
          <view class="video-share__icon" :style="{ background: ICONS[option.channel].color }">
            <text class="video-share__glyph">{{ ICONS[option.channel].glyph }}</text>
          </view>
          <text class="video-share__label">{{ option.label }}</text>
        </view>
        <!-- #endif -->
      </view>
      <button class="video-share__cancel" data-testid="video-share-cancel" @click="emit('close')">取消</button>
    </view>
  </template>
</template>

<style scoped>
button {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: normal;
}

button::after {
  border: 0;
}

.video-share__mask {
  position: fixed;
  inset: 0;
  z-index: 300;
  background: rgba(0, 0, 0, 0.45);
}

.video-share {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 301;
  display: flex;
  padding: 16px 0 env(safe-area-inset-bottom);
  flex-direction: column;
  gap: 12px;
  border-radius: 16px 16px 0 0;
  color: #202c42;
  background: #f4f5f7;
}

.video-share__head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.video-share__heading {
  font-size: 16px;
  font-weight: 600;
  line-height: 22px;
}

.video-share__x {
  position: absolute;
  top: -4px;
  right: 12px;
  display: flex;
  width: 30px;
  height: 30px;
  align-items: center;
  justify-content: center;
}

.video-share__item {
  display: flex;
  margin: 0 12px;
  padding: 10px;
  align-items: center;
  gap: 12px;
  border-radius: 12px;
  background: #ffffff;
}

.video-share__image {
  width: 56px;
  height: 56px;
  flex-shrink: 0;
  border-radius: 8px;
  background: #eef2f8;
}

.video-share__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.video-share__title {
  display: -webkit-box;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.video-share__code {
  color: #e85400;
  font-size: 12px;
  line-height: 17px;
}

.video-share__muted {
  color: #8a93a3;
  font-size: 12px;
  line-height: 17px;
}

.video-share__error {
  color: #d93a3a;
  font-size: 12px;
  line-height: 17px;
}

.video-share__channels {
  display: flex;
  padding: 6px 8px 4px;
  overflow-x: auto;
}

.video-share__channel {
  display: flex;
  min-width: 64px;
  flex: 1 0 64px;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.video-share__channel-btn {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: normal;
}

.video-share__channel-btn::after {
  border: 0;
}

.video-share__channel--waiting {
  opacity: 0.4;
}

.video-share__icon {
  display: flex;
  width: 48px;
  height: 48px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
}

.video-share__glyph {
  color: #ffffff;
  font-size: 18px;
  font-weight: 700;
}

.video-share__label {
  color: #5d6675;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

.video-share__cancel {
  display: flex;
  height: 50px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  color: #202c42;
  background: #ffffff;
  font-size: 16px;
}
</style>
