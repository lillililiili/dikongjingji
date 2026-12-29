<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Picture, TopRight } from '@element-plus/icons-vue'
import { useMediaPreview } from '@/core/ops/use-media-preview'
import { promotionPreviewPath } from '../../../../../packages/home-carousel/destination'
import '../../../../../packages/home-carousel/banner.css'
import { targetTypes, type PromotionContent } from './promotions'

const props = defineProps<{
  content: PromotionContent; city: string; cityName: string; targetName?: string; history?: boolean
}>()
const width = ref(390)
const frame = ref<HTMLElement>()
const phone = ref<HTMLElement>()
const availableWidth = ref(430)
const naturalHeight = ref(0)
const scale = computed(() => Math.min(1, availableWidth.value / width.value))
let observer: ResizeObserver | undefined
onMounted(() => {
  if (!frame.value || !phone.value || typeof ResizeObserver === 'undefined') return
  const measure = () => {
    if (frame.value?.clientWidth && phone.value?.offsetHeight) {
      availableWidth.value = frame.value.clientWidth
      naturalHeight.value = phone.value.offsetHeight
    }
  }
  observer = new ResizeObserver(measure)
  observer.observe(frame.value)
  observer.observe(phone.value)
  measure()
})
onBeforeUnmount(() => observer?.disconnect())
const { source, failed } = useMediaPreview(() => props.content.imageUrl)
const imageStyle = computed(() => ({
  backgroundImage: source.value ? `url(${JSON.stringify(source.value)})` : undefined,
  backgroundPosition: props.content.layout === 'LEGACY' ? undefined : `${props.content.focusX}% ${props.content.focusY}%`,
}))
const customerBase = computed(() => {
  const configured = import.meta.env.VITE_CUSTOMER_APP_URL?.trim()
  if (configured) {
    try {
      const url = new URL(configured)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return ''
      url.hash = ''; url.search = ''
      return url.href
    } catch { return '' }
  }
  if (location.port === '8444') return `${location.protocol}//${location.hostname}:8443/`
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  return local ? `${location.protocol}//${location.hostname}:5182/` : ''
})
const href = computed(() => {
  const path = promotionPreviewPath(props.content.targetType, props.content.targetId, props.city)
  return path && customerBase.value ? `${customerBase.value}#${path}` : undefined
})
</script>

<template>
  <section class="carousel-preview" aria-label="手机预览">
    <header class="preview-heading"><h2>{{ history ? '版本预览' : '手机预览' }}</h2>
      <el-radio-group v-model="width" size="small" aria-label="预览屏宽">
        <el-radio-button v-for="w in [360, 390, 430]" :key="w" :value="w">{{ w }}</el-radio-button>
      </el-radio-group>
    </header>
    <div class="preview-canvas">
      <div ref="frame" class="preview-frame" :style="{ width: width+'px', height: naturalHeight ? (naturalHeight * scale)+'px' : undefined }">
        <div ref="phone" class="preview-screen" :style="{ width: width+'px', transform: `scale(${scale})` }">
          <div class="preview-navigation" aria-hidden="true"><span>{{ cityName || '城市' }}</span><b>推荐</b><span>专业服务</span><span>赛事研学</span><span>体验</span></div>
          <div class="preview-search" aria-hidden="true"><span>搜索无人机、机器人、配件</span><b>搜索</b></div>
          <div class="preview-height">
            <a :class="['promotion-banner', 'promotion-banner--'+content.layout.toLowerCase(), 'promotion-banner--'+content.tone.toLowerCase(), { 'promotion-banner--first': content.pinned }]"
              :href="href" target="_blank" rel="noopener noreferrer" :aria-label="content.imageAlt || content.title || '轮播预览'">
              <span v-if="source" class="promotion-banner__image" :style="imageStyle" />
              <template v-if="content.layout !== 'POSTER'">
                <span class="promotion-banner__fade" />
                <span class="promotion-banner__copy">
                  <span v-if="content.tag" class="promotion-banner__tag">{{ content.tag }}</span>
                  <span v-if="content.title" class="promotion-banner__title">{{ content.title }}</span>
                  <span v-if="content.description" class="promotion-banner__description">{{ content.description }}</span>
                  <span v-if="content.actionLabel" class="promotion-banner__action">{{ content.actionLabel }}</span>
                </span>
              </template>
              <span v-if="!content.imageUrl && !content.title" class="preview-no-image"><el-icon><Picture /></el-icon>选好推广内容后在此预览</span>
            </a>
          </div>
        </div>
      </div>
    </div>
    <div v-if="failed" class="preview-note" role="status">图片预览失败，请核对素材。</div>
    <footer class="preview-destination">
      <div><span>点击后前往</span>
        <strong>{{ content.targetId ? `${targetTypes[content.targetType]} · ${targetName || content.title || '已选对象'}` : '待选择推广对象' }}</strong>
      </div>
      <a v-if="href" class="preview-link" :href="href" target="_blank" rel="noopener noreferrer">试点跳转 <el-icon><TopRight /></el-icon></a>
      <small v-else-if="content.targetId && !customerBase" class="preview-note">请配置客户 H5 地址后试跳</small>
    </footer>
  </section>
</template>

<style scoped>
.carousel-preview { min-width: 0; border: 1px solid var(--admin-border); border-radius: 8px; overflow: hidden; background: #fff; }
.preview-heading, .preview-destination { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 14px 16px; }
.preview-heading h2 { margin: 0; font-size: 15px; color: var(--admin-heading); }
.preview-canvas { display: flex; justify-content: center; padding: 16px 10px; background: #f3f5f8; }
.preview-frame { max-width: 100%; min-width: 0; }
.preview-screen { padding: 12px 0 15px; box-sizing: border-box; border-radius: 12px; box-shadow: inset 0 0 0 1px var(--admin-border); background: linear-gradient(#fff3e7, #f4f6fa); container-type: inline-size; transform-origin: top left; }
.preview-navigation, .preview-search { display: flex; align-items: center; gap: 13px; margin: 0 15px 10px; color: #293548; font-size: 12px; }
.preview-navigation { overflow: hidden; white-space: nowrap; }
.preview-navigation b { color: #dd5900; font-size: 15px; }
.preview-search { justify-content: space-between; background: #fff; border: 1px solid #ff6a00; border-radius: 20px; padding: 3px 3px 3px 12px; color: #6b778a; }
.preview-search b { padding: 3px 12px; border-radius: 12px; background: #ff6a00; color: #fff; }
.preview-height { height: clamp(178px, 49cqw, 228px); margin: 0 16px; border-radius: 18px; overflow: hidden; }
.preview-height a { text-decoration: none; }
.preview-no-image { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; gap: 8px; color: #526677; font-size: 13px; }
.preview-no-image .el-icon { font-size: 26px; }
.preview-destination > div { display: grid; gap: 4px; min-width: 0; }
.preview-destination span, .preview-note { font-size: 12px; color: var(--admin-text-secondary); }
.preview-destination strong { font-size: 13px; color: var(--admin-heading); overflow-wrap: anywhere; }
.preview-link { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--el-color-primary); text-decoration: none; }
.preview-link:hover { text-decoration: underline; }
</style>
