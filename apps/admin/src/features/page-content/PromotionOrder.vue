<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Rank } from '@element-plus/icons-vue'
import MediaPreview from '@/core/ops/MediaPreview.vue'
import { displayTitle, promotionError, promotions, stateLabel, type Promotion } from './promotions'

const props = defineProps<{ city: string; cityName: string }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const rows = ref<Promotion[]>([])
const initial = ref<string[]>([])
const changed = computed(() => rows.value.some((r,i) => r.id !== initial.value[i]))
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const dragId = ref('')
async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = (await promotions.order(props.city)).items
    initial.value = rows.value.map(r => r.id)
  } catch (e) { error.value = promotionError(e) }
  finally { loading.value = false }
}
onMounted(load)
function move(from: number, to: number) {
  if (saving.value || loading.value || from === to || !rows.value[from] || !rows.value[to]) return
  const [row] = rows.value.splice(from, 1)
  if (row) rows.value.splice(to, 0, row)
}
function drag(event: DragEvent, id: string) {
  dragId.value = id
  if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id) }
}
function drop(i: number) { move(rows.value.findIndex(r => r.id === dragId.value), i); dragId.value = '' }
async function save() {
  if (!changed.value || saving.value) return
  saving.value = true
  error.value = ''
  try { await promotions.saveOrder(props.city, rows.value); ElMessage.success('播放顺序已保存'); emit('saved') }
  catch (e) { error.value = promotionError(e) }
  finally { saving.value = false }
}
</script>

<template>
  <el-dialog :model-value="true" :title="`${cityName} · 播放顺序`" width="min(650px, 96vw)" :close-on-click-modal="false" :show-close="!saving" :close-on-press-escape="!saving" @close="emit('close')">
    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon><el-button link type="primary" @click="load">重新读取顺序</el-button></el-alert>
    <div v-loading="loading" class="order-body">
      <p v-if="rows.length">拖动轮播或使用上移、下移按钮。待开始的轮播到点后按此顺序展示。</p>
      <ol v-if="rows.length" aria-label="轮播的播放顺序">
        <li v-for="(r,i) in rows" :key="r.id" :draggable="!saving" @dragstart="drag($event,r.id)" @dragover.prevent @drop.prevent="drop(i)" @dragend="dragId = ''">
          <el-icon class="handle"><Rank /></el-icon><span class="order-number">{{ i+1 }}</span>
          <MediaPreview :url="(r.live || r.draft).imageUrl" :width="60" :height="36" />
          <div class="order-title"><strong>{{ displayTitle(r.live || r.draft) }}</strong><small>{{ stateLabel(r) }}</small></div>
          <div class="order-buttons"><el-button link :disabled="!i || saving" @click="move(i,i-1)">上移</el-button><el-button link :disabled="i === rows.length-1 || saving" @click="move(i,i+1)">下移</el-button></div>
        </li>
      </ol>
      <el-empty v-else-if="!loading && !error" description="该城市暂无展示中或待开始的轮播" />
    </div>
    <template #footer><el-button :disabled="saving" @click="emit('close')">取消</el-button><el-button type="primary" :loading="saving" :disabled="!changed || loading" @click="save">保存顺序</el-button></template>
  </el-dialog>
</template>

<style scoped>
.order-body { min-height: 132px; max-height: 62vh; overflow-y: auto; }
.order-body p { margin: 0 0 12px; color: var(--admin-text-secondary); font-size: 13px; }
.order-body ol { list-style: none; padding: 0; margin: 0; }
.order-body li { display: flex; align-items: center; gap: 10px; border-top: 1px solid var(--admin-border-subtle); padding: 9px 2px; }
.order-body .handle { cursor: grab; color: var(--admin-text-secondary); }
.order-number { min-width: 16px; font-variant-numeric: tabular-nums; }
.order-title { min-width: 0; flex: 1; display: grid; gap: 3px; }
.order-title strong { word-break: break-word; font-weight: 500; }
.order-title small { color: var(--admin-text-secondary); }
.order-buttons { flex: none; }
</style>
