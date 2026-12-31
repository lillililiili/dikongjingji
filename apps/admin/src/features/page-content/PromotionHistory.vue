<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { confirmAction } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import CarouselPreview from './CarouselPreview.vue'
import { displayTitle, promotionError, promotions, type Promotion, type PublishedRevision } from './promotions'

const props = defineProps<{ item: Promotion; cityName: string; hasLocalEdits: boolean }>()
const emit = defineEmits<{ close: []; restored: [row: Promotion] }>()
const revisions = ref<PublishedRevision[]>([])
const selected = ref<number | null>(null)
const revision = computed(() => revisions.value.find(r => r.version === selected.value))
const loading = ref(false)
const busy = ref(false)
const error = ref('')
async function load() {
  loading.value = true
  error.value = ''
  try {
    revisions.value = (await promotions.history(props.item)).items
    selected.value = revisions.value[0]?.version ?? null
  } catch (e) { error.value = promotionError(e) }
  finally { loading.value = false }
}
onMounted(load)
async function restore() {
  const saved = revision.value
  if (!saved || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const draftWarning = props.hasLocalEdits || props.item.hasDraft ? '本轮草稿中的修改将被所选版本替换。' : ''
    const pinNotice = saved.content.pinned ? '恢复后这张轮播会置顶。' : props.item.live?.pinned ? '恢复后这张轮播将取消置顶。' : ''
    if (!await confirmAction({ title: '恢复并发布', message: `将按所选版本的画面、去向和排期重新发布到${props.cityName}。${pinNotice}${draftWarning}`, confirmText: '确认恢复' })) return
    const row = await promotions.restore(props.item, saved.version)
    ElMessage.success('已恢复所选版本')
    emit('restored', row)
  } catch (e) { error.value = promotionError(e) }
  finally { busy.value = false }
}
</script>

<template>
  <el-dialog :model-value="true" title="已发布版本" width="min(650px, 95vw)" :close-on-click-modal="false" :show-close="!busy" :close-on-press-escape="!busy" @close="emit('close')">
    <div v-loading="loading" class="history-body">
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon><el-button v-if="!revisions.length" link type="primary" @click="load">重试</el-button></el-alert>
      <el-empty v-if="!loading && !error && !revisions.length" description="暂无已发布版本" />
      <template v-if="revisions.length">
        <el-select v-model="selected" aria-label="已发布版本" placeholder="选择版本">
          <el-option v-for="r in revisions" :key="r.version" :value="r.version" :label="[`版本 ${r.version}`, r.at && formatDateTime(r.at), r.operatorName].filter(Boolean).join(' · ')" />
        </el-select>
        <template v-if="revision">
          <div class="history-caption"><strong>{{ displayTitle(revision.content) }}</strong>
            <span v-if="revision.content.pinned">置顶 · 长期展示</span>
            <span v-else>{{ revision.content.startsAt ? formatDateTime(revision.content.startsAt) : '立即开始' }} 至 {{ revision.content.endsAt ? formatDateTime(revision.content.endsAt) : '长期' }}</span>
          </div>
          <CarouselPreview :content="revision.content" :city="item.cityCode" :city-name="cityName" :target-name="item.draft.targetId === revision.content.targetId && item.draft.targetType === revision.content.targetType ? item.targetName : undefined" history />
        </template>
      </template>
    </div>
    <template #footer><el-button :disabled="busy" @click="emit('close')">关闭</el-button><el-button type="primary" :loading="busy" :disabled="!revision" @click="restore">恢复并发布</el-button></template>
  </el-dialog>
</template>

<style scoped>
.history-body { min-height: 110px; display: grid; align-content: start; gap: 12px; }
.history-caption { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: baseline; }
.history-caption span { font-size: 12px; color: var(--admin-text-secondary); }
</style>
