<script setup lang="ts">
import { getCurrentInstance, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { CANVAS_ID, WIDTH, HEIGHT, createPoster, savePoster, type PosterResult } from './product-poster'
import type { ShareTarget } from './share-link'

const props = defineProps<{ target: ShareTarget; subtitle: string | null }>()
const emit = defineEmits<{ back: []; close: [] }>()
const instance = getCurrentInstance()!
const poster = ref<PosterResult>()
const busy = ref(true)
const saving = ref(false)
const error = ref('')
const saveError = ref('')
let sequence = 0
let browser = false
// #ifdef H5
browser = true
// #endif

async function generate() {
  const round = ++sequence
  busy.value = true
  poster.value = undefined
  error.value = ''
  saveError.value = ''
  await nextTick()
  if (sequence !== round) return
  try {
    const result = await createPoster(props.target, props.subtitle, instance.proxy!)
    if (sequence === round) poster.value = result
  } catch {
    if (sequence === round) error.value = '海报生成失败，请重试或返回复制链接。'
  } finally {
    if (sequence === round) busy.value = false
  }
}

async function save() {
  if (!poster.value || saving.value) return
  const round = sequence
  saving.value = true
  saveError.value = ''
  try {
    await savePoster(poster.value.src, props.target.title)
    if (sequence === round && !browser) uni.showToast({ title: '已保存到相册', icon: 'success' })
  } catch {
    if (sequence === round) saveError.value = browser
      ? '下载失败，请长按海报保存或重试。'
      : '保存失败，请检查相册权限和可用空间后重试。'
  } finally {
    saving.value = false
  }
}

watch(() => props.target, generate, { immediate: true })
onBeforeUnmount(() => { sequence++ })
</script>

<template>
  <view class="poster-mask" @click.self="emit('close')" @touchmove.stop.prevent>
    <view class="poster" data-testid="product-poster" role="dialog" aria-label="商品海报">
      <view class="heading">
        <text>商品海报</text>
        <button aria-label="关闭海报" class="dismiss" @click="emit('close')">×</button>
      </view>
      <view v-if="busy" class="wait" role="status">正在生成海报…</view>
      <view v-else-if="error" class="wait error" role="alert">{{ error }}</view>
      <image v-else-if="poster" :src="poster.src" class="preview" mode="aspectFit"
             :style="{ aspectRatio: WIDTH + '/' + poster.height }"
             :aria-label="target.title + '二维码海报'" data-testid="poster-preview" show-menu-by-longpress />
      <view v-if="saveError" class="hint error" role="alert">{{ saveError }}</view>
      <view v-else-if="poster && !poster.hasCover && target.imageUrl" class="hint" role="status">
        商品图加载失败，已生成文字版。
        <button class="retry" @click="generate">重新生成</button>
      </view>
      <view v-else-if="poster" class="hint">保存后可分享给好友扫码查看</view>
      <view class="actions">
        <button data-testid="poster-back" @click="emit('back')">返回分享</button>
        <button v-if="error" class="primary" @click="generate">重新生成</button>
        <button v-else class="primary" data-testid="poster-save" :disabled="!poster || saving" :loading="saving"
                @click="save">{{ browser ? '下载海报' : '保存到相册' }}</button>
      </view>
    </view>
    <!-- #ifndef H5 -->
    <canvas :canvas-id="CANVAS_ID" :id="CANVAS_ID" aria-hidden="true" :hidpi="false" class="work"
            :style="{ width: WIDTH + 'px', height: HEIGHT + 'px' }" />
    <!-- #endif -->
  </view>
</template>

<style scoped>
.poster-mask {
  position: fixed; inset: 0; z-index: 305; background: rgba(13, 22, 37, .68);
  display: flex; align-items: center; justify-content: center;
  padding: calc(16px + env(safe-area-inset-top)) 16px calc(16px + env(safe-area-inset-bottom));
}
.poster {
  display: flex; flex-direction: column; width: 100%; max-width: 398px; max-height: 100%;
  padding: 0 16px 16px; box-sizing: border-box; background: #fff; border-radius: 18px; color: #202c42;
}
.heading, .actions { display: flex; align-items: center; justify-content: space-between; flex: none; }
.heading { font-size: 18px; font-weight: 700; min-height: 56px; }
button { padding: 0; margin: 0; background: transparent; border: none; line-height: 44px; font-size: 15px; }
button::after { border: none; }
.dismiss { color: #536178; width: 44px; font-size: 26px; margin-right: -12px; }
.preview { display: block; align-self: center; width: 100%; height: auto; min-height: 0; border: 1px solid #e6ebf3; border-radius: 8px; box-sizing: border-box; }
.wait { text-align: center; padding: 60px 0; color: #52647e; }
.hint { flex: none; font-size: 13px; line-height: 20px; padding: 12px 0; text-align: center; color: #536178; }
.error { color: #b42318; }
.retry { display: inline; color: #b34800; font-size: inherit; line-height: inherit; }
.actions { gap: 12px; }
.actions button { flex: 1; border-radius: 999px; color: #35455c; background: #f1f4f8; }
.actions .primary { color: white; background: #ff6a00; font-weight: 600; }
.actions .primary[disabled] { opacity: .55; }
.work { position: fixed; left: -2000px; top: 0; pointer-events: none; }
</style>
