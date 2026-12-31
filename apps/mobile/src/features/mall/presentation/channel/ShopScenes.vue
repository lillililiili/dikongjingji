<script setup lang="ts">
import { computed, ref } from 'vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { SCENE_ORDER } from '../../application/product-selection'
import type { MallFacets, MallProductCard } from '../../domain/mall'

const props = defineProps<{ facets: MallFacets; products: MallProductCard[] }>()
const emit = defineEmits<{ choose: [name: string] }>()
const more = ref(false)
const failed = ref<string[]>([])
const scenes = computed(() => SCENE_ORDER.filter(name => props.facets.scenes.includes(name))
  .map(name => ({
    name,
    cover: props.facets.sceneCovers?.[name]?.url ||
      props.products.find(p => p.scenes?.includes(name) && p.coverImage)?.coverImage?.url,
  })))
</script>

<template>
  <view v-if="scenes.length" class="scene-section">
    <view class="section-title">
      <text>场景选机</text>
      <button v-if="scenes.length > 4" :aria-expanded="more" @click="more = !more">
        {{ more ? '收起' : '全部场景' }}
        <LineIcon :name="more ? 'chevronUp' : 'chevronDown'" :size="14" />
      </button>
    </view>
    <view class="scenes">
      <button v-for="scene in scenes.slice(0, more ? scenes.length : 4)" :key="scene.name" class="scene"
        data-testid="shop-scene" @click="emit('choose', scene.name)">
        <image v-if="scene.cover && !failed.includes(scene.name)" :src="scene.cover" mode="aspectFill"
          lazy-load aria-hidden="true" @error="failed.push(scene.name)" />
        <view class="caption">{{ scene.name }}<LineIcon name="chevronRight" :size="14" color="white" /></view>
      </button>
    </view>
  </view>
</template>

<style scoped>
.section-title { min-height: 44px; display: flex; align-items: center; justify-content: space-between; font-size: 18px; font-weight: 750; }
.section-title button, .scene { padding: 0; margin: 0; min-width: 0; border: 0; line-height: 1.4; }
.section-title button { display: flex; align-items: center; height: 44px; background: transparent; color: #697180; font-size: 13px; }
button::after { border: none; }
.scenes { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px; }
.scene { position: relative; height: clamp(84px,25vw,138px); border-radius: 12px; overflow: hidden; background: #445b73; }
.scene:only-child { grid-column: span 2; }
.scene image { width: 100%; height: 100%; }
.caption { position: absolute; inset: 0; padding: 12px; display: flex; justify-content: space-between; align-items: flex-end; background: linear-gradient(180deg,transparent 15%,rgba(7,18,30,.76)); color: white; font-size: 15px; font-weight: 650; }
</style>
