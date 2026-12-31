<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { mallApi } from '@/features/mall/data/mall-api-client'
import { buildMallCatalogUrl } from '@/features/mall/navigation/mall-routes'
import { useThumbnail } from '@/shared/ui/use-thumbnail'
import LineIcon from '@/shared/ui/LineIcon.vue'

const props = defineProps<{ cityCode: string; local: boolean }>()
const { thumbnail, retryOriginal } = useThumbnail()
// Search shortcuts only. The catalog determines both availability and cover.
const searches = [
  ['教育实训', '教学'], ['工业巡检', '巡检'], ['科研开发', '科研'],
  ['商业服务', '配送'], ['家庭陪伴', '陪伴'], ['旅行航拍', '航拍'],
  ['地理测绘', '测绘'], ['农业植保', '植保'],
]
type Scene = { keyword: string; label: string; url: string; cover: string }
const emit = defineEmits<{ options: [scenes: Scene[]]; status: [state: 'loading' | 'ready' | 'error'] }>()
const scenes = ref<Scene[]>([])
const failed = ref(false)
let request = 0

async function reload() {
  const id = ++request
  emit('status', 'loading')
  const shelf = props.local ? 'CITY' : 'NATIONWIDE'
  const cityCode = props.cityCode
  failed.value = false
  const results: Scene[] = []
  // Leave request slots free for the main feed, images and local goods.
  for (let index = 0; index < searches.length; index += 2) {
    const batch = await Promise.all(searches.slice(index, index + 2).map(async ([label, keyword]) => {
      const target = { cityCode, shelf, keyword } as const
      try {
        const { items } = await mallApi.loadProducts({ ...target, category: null, sort: 'DEFAULT' }, 1, 1)
        if (items.length) return { label, keyword, cover: items[0].coverImage?.url ?? '', url: buildMallCatalogUrl(target) }
      } catch {
        if (request === id) failed.value = true
      }
    }))
    if (id !== request) return
    for (const item of batch) if (item) results.push(item)
  }
  scenes.value = results
  emit('options', results)
  emit('status', failed.value ? 'error' : 'ready')
}
watch(() => [props.cityCode, props.local], () => {
  scenes.value = []
  void reload()
}, { immediate: true })
function open(url: string) { uni.navigateTo({ url }) }
onBeforeUnmount(() => { request++ })
defineExpose({ reload })
</script>

<template>
  <view v-if="scenes.length || failed" class="scenes">
    <view class="scenes__heading">场景选机</view>
    <scroll-view v-if="scenes.length" scroll-x :show-scrollbar="false" class="scenes__rail">
      <button v-for="item in scenes" :key="item.label" class="scenes__item message-obstacle" @tap="open(item.url)">
        <image v-if="item.cover" class="scenes__image" :src="thumbnail(item.cover)" mode="aspectFill"
          lazy-load webp @error="retryOriginal(item.cover)" />
        <view class="scenes__caption">
          {{ item.label }}<LineIcon name="chevronRight" :size="14" color="#fff" />
        </view>
      </button>
    </scroll-view>
    <button v-if="failed" class="scenes__retry" @tap="reload">场景加载不完整，点此重试</button>
  </view>
</template>

<style scoped>
.scenes { margin-top: 20px; }
.scenes__heading { font-size: 20px; font-weight: 700; color: #17191d; margin-bottom: 12px; }
.scenes__rail { white-space: nowrap; width: 100%; }
.scenes__item {
  display: inline-block;
  position: relative;
  margin: 0 10px 0 0;
  padding: 0;
  width: 38%;
  height: clamp(88px, 25vw, 135px);
  border-radius: 13px;
  overflow: hidden;
  background: #556272;
  vertical-align: top;
}
.scenes__item::after, .scenes__retry::after { border: 0; }
.scenes__image, .scenes__caption { position: absolute; inset: 0; width: 100%; height: 100%; }
.scenes__caption {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  box-sizing: border-box;
  padding: 11px;
  background: linear-gradient(transparent 25%, rgba(5, 9, 17, .8));
  color: white;
  font-size: 15px;
  line-height: 17px;
  font-weight: 600;
}
.scenes__retry { background: transparent; color: #bf4d00; font-size: 13px; line-height: 44px; }
</style>
