<script lang="ts">
import { defineComponent } from 'vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

export default defineComponent({
  components: { LineIcon },
  props: {
    path: { type: String, required: true },
    duration: { type: String, required: true },
    disabled: Boolean,
  },
  emits: ['frame', 'replace'],
  data() {
    return { source: '', poster: '', loading: true, playing: false, failed: false }
  },
  mounted() {
    this.source = this.path
    // #ifdef APP-PLUS
    if (!/^(file|content):/.test(this.path)) {
      this.source = 'file://' + (this.path.startsWith('/') ? this.path : plus.io.convertLocalFileSystemURL(this.path))
    }
    // #endif
  },
  methods: {
    stopPlayback() { this.playing = false },
    receiveFrame(result: string) {
      this.loading = false
      this.failed = result === 'error'
      this.poster = this.failed ? '' : result
      this.$emit('frame', this.poster)
    },
    playbackError() {
      this.playing = false
      this.failed = true
    },
  },
})
</script>

<template>
  <view class="clip" :frame-source="source" :change:frame-source="videoFrame.capture">
    <template v-if="playing">
      <video class="clip__media" data-testid="video-publish-player" :src="path" autoplay controls
             object-fit="contain" @ended="stopPlayback" @error="playbackError" />
      <button role="button" class="clip__close" data-testid="video-publish-close" aria-label="关闭预览"
              tabindex="0" @keydown.enter.space.prevent="stopPlayback" @click="stopPlayback">
        <LineIcon name="close" color="#fff" :size="18" />
      </button>
    </template>
    <template v-else>
      <text v-if="loading" role="status">正在提取画面…</text>
      <text v-else-if="failed" role="alert">无法播放此视频，请更换视频或转为 H.264 格式</text>
      <button v-else role="button" class="clip__media clip__play" data-testid="video-publish-play"
              aria-label="播放预览" :disabled="disabled" :tabindex="disabled ? -1 : 0"
              @keydown.enter.space.prevent="playing = !disabled" @click="playing = true">
        <image v-if="poster" class="clip__media" data-testid="video-publish-poster" :src="poster" mode="aspectFill" />
        <view class="clip__icon"><LineIcon d="M7 4l13 8-13 8Z" color="#fff" fill="#fff" :size="24" /></view>
        <text v-if="!poster" class="clip__hint">未提取到画面，可自选封面</text>
      </button>
      <text class="clip__time">{{ duration }}</text>
      <button role="button" class="clip__replace" data-testid="video-publish-pick" aria-label="更换视频"
              :disabled="disabled" :tabindex="disabled ? -1 : 0"
              @keydown.enter.space.prevent="$emit('replace')" @click="$emit('replace')"><text>更换视频</text></button>
    </template>
  </view>
</template>

<script module="videoFrame" lang="renderjs">
import renderer from './video-frame'
export default renderer
</script>

<style scoped>
.clip {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  box-sizing: border-box;
  min-height: clamp(140px, 40vw, 176px);
  padding: 8px 12px 32px;
  border-radius: 15px;
  background: #282a30;
  color: white;
  text-align: center;
  font-size: 13px;
}
.clip button { margin: 0; padding: 0; background: transparent; line-height: 1.4; color: white; }
.clip button::after { border: none; }
.clip button:focus-visible { outline: 2px solid #fff; outline-offset: -3px; }
.clip__media { position: absolute; inset: 0; width: 100%; height: 100%; }
.clip__play, .clip__icon, .clip__close, .clip__replace { display: flex; align-items: center; justify-content: center; }
.clip__play { flex-direction: column; }
.clip__icon { position: relative; width: 44px; height: 44px; border-radius: 50%; background: rgba(0,0,0,.52); }
.clip__time, .clip__replace text, .clip__close :deep(.line-icon) {
  padding: 4px 9px; font-size: 12px; line-height: 16px; border-radius: 16px; background: rgba(15,16,20,.68);
}
.clip__time { position: absolute; left: 8px; bottom: 9px; font-variant-numeric: tabular-nums; pointer-events: none; }
.clip__replace { position: absolute; right: 0; bottom: 0; width: 82px; height: 44px; }
.clip__close { position: absolute; top: 0; right: 0; width: 44px; height: 44px; }
.clip__close :deep(.line-icon) { padding: 5px; }
.clip__hint { margin: 5px 0 22px; font-size: 11px; }
@media (max-height: 700px) { .clip { min-height: 124px; } }
</style>
