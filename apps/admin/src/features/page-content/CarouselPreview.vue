<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Picture, TopRight } from '@element-plus/icons-vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { useMediaPreview } from '@/core/ops/use-media-preview'
import { promotionPreviewPath } from '../../../../../packages/home-carousel/destination'
import '../../../../../packages/home-carousel/banner.css'
import { targetTypes, type PromotionContent } from './promotions'

const props = defineProps<{
  content: PromotionContent; city: string; cityName: string; targetName?: string; history?: boolean
  index?: number; count?: number; unpublished?: boolean
}>()
const { closedCityStatus } = useCityNames()
const closed = computed(() => closedCityStatus(props.city))
const shortCity = computed(() => {
  const name = props.cityName || '城市'
  return name.length > 2 && name.endsWith('市') ? name.slice(0, -1) : name
})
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
    <header class="preview-heading"><h2>{{ history ? '版本预览' : '手机预览' }}<small v-if="unpublished">未发布</small></h2>
      <el-radio-group v-model="width" size="small" aria-label="预览屏宽">
        <el-radio-button v-for="w in [360, 390, 430]" :key="w" :value="w">{{ w }}</el-radio-button>
      </el-radio-group>
    </header>
    <div class="preview-canvas">
      <div ref="frame" class="preview-frame" :style="{ width: width+'px', height: naturalHeight ? (naturalHeight * scale)+'px' : undefined }">
        <div ref="phone" class="preview-screen" :style="{ width: width+'px', transform: `scale(${scale})` }">
          <!-- 与客户 HomeHeader 的推荐频道对齐，宽度由预览屏决定。 -->
          <div class="home-header" aria-hidden="true">
            <div class="home-header__city">
              <span class="home-header__city-name">{{ shortCity }}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="#202c42"><path d="M6 9l6 6 6-6z" /></svg>
            </div>
            <div class="home-header__divider" />
            <div class="home-header__channel-track">
              <span class="home-header__channel active">推荐</span>
              <template v-if="!closed">
                <span class="home-header__channel">专业服务</span>
                <span class="home-header__channel">赛事研学</span>
              </template>
            </div>
          </div>
          <div class="home-header__search" aria-hidden="true">
            <div class="home-header__scan">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#202c42" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16" />
              </svg>
            </div>
            <span class="home-header__entry-text">{{ closed ? '搜索全国发货商品' : '搜索无人机、机器人、配件' }}</span>
            <span class="home-header__submit">搜索</span>
          </div>
          <div v-if="closed" class="city-closed" aria-hidden="true">
            <div class="city-closed__summary">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#b24d14" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z" />
              </svg>
              <span>{{ shortCity }}{{ closed === 'CLOSED' ? '暂未开通' : '城市站筹备中' }} · 可选全国发货商品</span>
              <span class="city-closed__toggle">查看</span>
            </div>
          </div>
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
            <div v-if="count && count > 1" class="position" :class="{ legacy: content.layout === 'LEGACY' }" aria-hidden="true">
              <span v-for="n in count" :key="n" :class="{ current: n - 1 === index }" />
            </div>
          </div>
        </div>
      </div>
    </div>
    <div v-if="failed" class="preview-note" role="status">图片预览失败，请核对素材。</div>
    <footer class="preview-destination">
      <div><span>点击后前往</span>
        <strong>{{ content.targetId ? `${targetTypes[content.targetType]} · ${targetName || content.title || '已选对象'}` : '待选择推广对象' }}</strong>
      </div>
      <a v-if="href" class="preview-link" :href="href" target="_blank" rel="noopener noreferrer">查看跳转页面 <el-icon><TopRight /></el-icon></a>
      <small v-else-if="content.targetId && !customerBase" class="preview-note">请先配置客户网页版地址</small>
    </footer>
  </section>
</template>

<style scoped>
.carousel-preview { min-width: 0; border: 1px solid var(--admin-border); border-radius: 8px; overflow: hidden; background: #fff; }
.preview-heading, .preview-destination { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 14px 16px; }
.preview-heading h2 { margin: 0; font-size: 15px; color: var(--admin-heading); }
.preview-heading small { margin-left: 8px; color: var(--admin-text-secondary); font-size: 12px; font-weight: 400; }
.preview-canvas { display: flex; justify-content: center; padding: 16px 10px; background: #f3f5f8; }
.preview-frame { max-width: 100%; min-width: 0; }
.preview-screen {
  padding: 3px 0 12px;
  box-sizing: border-box;
  border-radius: 12px;
  background: white;
  font: 16px/1.2 -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
  container-type: inline-size;
  transform-origin: top left;
}
.home-header, .home-header__city, .home-header__channel-track, .home-header__channel,
.home-header__search, .home-header__scan, .home-header__submit { display: flex; align-items: center; }
.home-header { padding-left: 16px; height: 44px; }
.home-header__city { height: 44px; gap: 2px; margin-right: 6px; color: #171b22; }
.home-header__city-name { font-size: 15px; font-weight: 600; max-width: 72px; }
.home-header__divider { width: 1px; height: 16px; margin-right: 2px; background: #e4e8ed; }
.home-header__channel-track { flex: 1; min-width: 0; overflow: hidden; justify-content: space-evenly; gap: 2px; padding-right: 4px; }
.home-header__channel { flex: none; height: 44px; padding: 0 6px; font-size: 15px; color: #5d6673; white-space: nowrap; }
.home-header__channel.active { position: relative; font-size: 19px; font-weight: 750; color: #101721; }
.home-header__channel.active::before { content: ''; position: absolute; bottom: 3px; left: 50%; margin-left: -8px; width: 19px; height: 3px; border-radius: 3px; background: #ff6a00; }
@container (max-width: 360px) {
  .home-header__channel { font-size: 14px; padding: 0 4px; }
  .home-header__channel.active { font-size: 17px; }
}
.home-header__search { box-sizing: border-box; height: 39px; padding-right: 4px; margin: 16px 16px 12px; gap: 8px; border: 1px solid #edf0f3; border-radius: 12px; background: #f3f5f8; }
.home-header__scan { height: 44px; flex: none; gap: 8px; padding-left: 12px; }
.home-header__scan::after { content: ''; width: 1px; height: 16px; background: #d6dae0; }
.home-header__entry-text, .home-header__city-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.home-header__entry-text { font-size: 13px; color: #79818e; margin-right: auto; }
.home-header__submit { flex: none; height: 32px; padding: 0 13px; color: #da5000; font-weight: 600; font-size: 14px; }
.city-closed { padding: 2px 16px 6px; }
.city-closed__summary { display: flex; align-items: center; gap: 6px; box-sizing: border-box; min-height: 38px; padding: 7px 12px; border-radius: 10px; background: #fff7ec; color: #6d462c; font-size: 12px; }
.city-closed__toggle { margin-left: auto; color: #9d430e; white-space: nowrap; }
.preview-height { position: relative; height: clamp(178px, 49cqw, 228px); margin: 0 16px; border-radius: 18px; overflow: hidden; box-shadow: 0 7px 22px rgba(48,74,117,.07); }
.preview-height a { text-decoration: none; }
.position { position: absolute; inset: auto 0 11px; display: flex; justify-content: center; gap: 4px; pointer-events: none; }
.position.legacy { justify-content: flex-end; padding-right: 20px; }
.position span { width: 4px; height: 4px; border-radius: 3px; background: #ffffff80; }
.position .current { width: 15px; background: white; }
.preview-no-image { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; gap: 8px; color: #526677; font-size: 13px; }
.preview-no-image .el-icon { font-size: 26px; }
.preview-destination > div { display: grid; gap: 4px; min-width: 0; }
.preview-destination span, .preview-note { font-size: 12px; color: var(--admin-text-secondary); }
.preview-destination strong { font-size: 13px; color: var(--admin-heading); overflow-wrap: anywhere; }
.preview-link { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--el-color-primary); text-decoration: none; }
.preview-link:hover { text-decoration: underline; }
</style>
