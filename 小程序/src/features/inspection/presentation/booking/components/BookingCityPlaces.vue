<script setup lang="ts">
import { ref } from 'vue'
import { mapPlaceProvider } from '@/features/place/data/map-place-provider-client'
import type { MapPlace } from '@/features/place/domain/map-place'

const props = defineProps<{ cityCode: string }>()
const emit = defineEmits<{ choose: [place: MapPlace] }>()
const open = ref(false)
const keyword = ref('')
const places = ref<MapPlace[]>([])
const state = ref<'loading' | 'ready' | 'error'>('loading')
let revision = 0

async function search() {
  const current = ++revision
  state.value = 'loading'
  try {
    const found = await mapPlaceProvider.list({ code: props.cityCode }, keyword.value.trim(), null)
    if (current !== revision) return
    places.value = found
    state.value = 'ready'
  } catch {
    if (current === revision) state.value = 'error'
  }
}
function toggle() {
  open.value = !open.value
  if (open.value) void search()
}
function choose(place: MapPlace) {
  emit('choose', place)
  open.value = false
}
</script>

<template>
  <view class="city-places">
    <button class="city-places__link" data-testid="booking-city-places" :aria-expanded="open" @click="toggle">
      {{ open ? '收起常用地点' : '从本城常用地点选择' }}
    </button>
    <view v-if="open" class="city-places__panel">
      <view class="city-places__search">
        <input v-model="keyword" aria-label="地点名称或地址" placeholder="地点名称或地址" confirm-type="search" @confirm="search" />
        <button class="city-places__link" @click="search">搜索</button>
      </view>
      <text v-if="state === 'loading'" role="status">正在查询地点…</text>
      <view v-else-if="state === 'error'" role="status">地点加载失败 <button class="city-places__link" @click="search">重新加载</button></view>
      <text v-else-if="!places.length" role="status">没有匹配的常用地点，可更换关键词或在地图上选点。</text>
      <button v-for="place in state === 'ready' ? places : []" :key="place.placeId" class="city-places__item" data-testid="booking-city-place" @click="choose(place)">
        <text>{{ place.name }}</text><text>{{ place.address }}</text>
      </button>
    </view>
  </view>
</template>

<style scoped>
.city-places__link { display: inline-flex; align-items: center; min-height: 34px; margin: 0; padding: 0 8px; color: #a24612; background: transparent; font-size: 13px; line-height: 1.4; }
.city-places__link::after, .city-places__item::after { border: 0; }
.city-places__panel { margin-bottom: 8px; padding: 10px; border-radius: 12px; background: #f7f8fa; color: #49566a; font-size: 13px; }
.city-places__search { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.city-places__search input { flex: 1; min-width: 0; padding: 8px; border-radius: 6px; background: white; }
.city-places__item { display: flex; flex-direction: column; align-items: flex-start; width: 100%; padding: 8px; margin: 0; border-bottom: 1px solid #e4e8ed; background: transparent; text-align: left; font-size: 14px; line-height: 1.5; }
.city-places__item text + text { color: #616d7e; font-size: 12px; }
</style>
