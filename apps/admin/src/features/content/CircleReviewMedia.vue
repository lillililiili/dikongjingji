<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

import { http } from '@/core/http'
import { createCircleApi } from './circle-api'

const props = defineProps<{ images: string[]; video: string; evidence?: boolean }>()
const emit = defineEmits<{ ready: [value: boolean] }>()
const api = createCircleApi(http)
const sources = ref<string[]>([])
const failed = ref(false)
const loaded = new Set<string>()
let sequence = 0

function clear() {
  ++sequence
  for (const url of sources.value) if (url) URL.revokeObjectURL(url)
  sources.value = []
  loaded.clear()
}

function mark(url: string) {
  if (!sources.value.includes(url) || failed.value) return
  loaded.add(url)
  if (loaded.size === props.images.length + (props.video ? 1 : 0)) emit('ready', true)
}

function fail() {
  failed.value = true
  emit('ready', false)
}

async function read() {
  clear()
  const ticket = sequence
  failed.value = false
  const files = props.video ? [...props.images, props.video] : props.images
  emit('ready', !files.length)
  await Promise.all(files.map(async (path, index) => {
    try {
      const blob = await api.media(path, index === props.images.length)
      if (sequence === ticket) sources.value[index] = URL.createObjectURL(blob)
    } catch {
      if (sequence === ticket) fail()
    }
  }))
}

watch(() => JSON.stringify([props.images, props.video]), read, { immediate: true })
onBeforeUnmount(clear)
</script>

<template>
  <template v-for="(url, i) in sources" :key="url || i">
    <el-image v-if="url && i < images.length" fit="cover" class="thumb" :src="url" :alt="evidence ? '被举报私信图片' : '帖子配图'"
              :preview-src-list="sources.slice(0, images.length).filter(Boolean)"
              :initial-index="sources.slice(0, i).filter(Boolean).length" preview-teleported
              @load="mark(url)" @error="fail" />
    <video v-else-if="url" controls preload="metadata" :src="url" @loadedmetadata="mark(url)" @error="fail" />
  </template>
  <el-alert v-if="failed" type="warning" :closable="false">
    {{ evidence ? '举报附图读取失败。' : '有附件无法读取，暂不能通过审核。' }}<el-button link type="primary" @click="read">重新加载</el-button>
  </el-alert>
</template>

<style scoped>
.thumb { width: 106px; height: 88px; border-radius: 6px; margin: 4px 8px 4px 0; }
video { display: block; width: 100%; max-height: 360px; }
</style>
