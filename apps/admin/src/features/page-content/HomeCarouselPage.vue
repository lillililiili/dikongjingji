<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Iphone, Plus, Sort } from '@element-plus/icons-vue'
import DeleteDraftButton from '@/core/ops/DeleteDraftButton.vue'
import MediaPreview from '@/core/ops/MediaPreview.vue'
import { confirmAction } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import PagedTable from '@/core/ui/PagedTable.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { usePagedList } from '@/core/ui/use-paged-list'
import CityPicker from '@/features/content/components/CityPicker.vue'
import LiveCarouselPreview from './LiveCarouselPreview.vue'
import PromotionOrder from './PromotionOrder.vue'
import { displayTitle, pinChange, promotionError, promotions, promotionStates, stateLabel, targetTypes, type Promotion, type PromotionFilters, type PromotionState } from './promotions'

const { cityName } = useCityNames()
const router = useRouter()
const route = useRoute()
const list = usePagedList(promotions.list, { cityCode: '', state: '' } as PromotionFilters)
const query = computed(() => ({ cityCode: list.filters.cityCode || undefined, state: list.filters.state || undefined }))
const arrangement = ref(false)
const preview = ref<{ city: string; id?: string } | null>(null)
const copying = ref<Promotion | null>(null)
const destination = ref('')
const busy = ref(false)
const error = ref('')
const copyError = ref('')
watch(() => [route.query.cityCode, route.query.state], ([city, state]) => {
  list.filters.cityCode = typeof city === 'string' && /^\d{6}$/.test(city) ? city : ''
  list.filters.state = typeof state === 'string' && Object.hasOwn(promotionStates, state) ? state as PromotionState : ''
  void list.search()
}, { immediate: true })
function filter() { void router.replace({ name: 'home-carousel', query: query.value }) }
function edit(row?: Promotion) {
  return router.push(row ? { name: 'home-carousel-edit', params: { city: row.cityCode, id: row.id }, query: query.value }
    : { name: 'home-carousel-new', query: query.value })
}
const tone = { DRAFT: 'info', SCHEDULED: 'primary', LIVE: 'success', EXPIRED: 'info', OFFLINE: 'warning' } as const
function displayed(row: Promotion) { return row.state === 'DRAFT' || row.state === 'OFFLINE' ? row.draft : (row.live ?? row.draft) }
function destinationName(row: Promotion) {
  const c = displayed(row)
  if (c === row.live && row.liveTargetName) return row.liveTargetName
  if (c.targetType === row.draft.targetType && c.targetId === row.draft.targetId) return row.targetName
  return c.title
}
const rows = computed(() => list.items.value.map(item => {
  const content = displayed(item)
  return {
    ...item, key: item.cityCode+'/'+item.id, content, title: displayTitle(content),
    pinned: item.state === 'LIVE' && item.live?.pinned, canPin: !!pinChange(item),
    destinationName: destinationName(item), destinationType: targetTypes[content.targetType],
    statusText: stateLabel(item), statusTone: item.issue && item.state === 'LIVE' ? 'warning' : tone[item.state],
  }
}))
const suggestedOrderCities = computed(() => {
  const seen = new Set<string>()
  const result: Array<{ code: string; name: string }> = []
  const prioritized = [
    ...list.items.value.filter(item => item.state === 'LIVE' || item.state === 'SCHEDULED'),
    ...list.items.value,
  ]
  for (const item of prioritized) {
    if (!item.cityCode || seen.has(item.cityCode)) continue
    seen.add(item.cityCode)
    result.push({ code: item.cityCode, name: cityName(item.cityCode) })
  }
  return result
})
function canPublish(row: Promotion) { return row.state === 'DRAFT' || row.state === 'OFFLINE' || row.hasDraft }
function canOffline(row: Promotion) { return row.state === 'LIVE' || row.state === 'SCHEDULED' }
async function togglePin(row: Promotion) {
  const content = pinChange(row)
  if (busy.value || !content) return
  const name = cityName(row.cityCode)
  const title = displayTitle(content)
  const current = rows.value.find(item => item.cityCode === row.cityCode && item.pinned && item.id !== row.id)
  if (content.pinned && current) {
    const step = current.issue ? '请先下线这张失效的轮播' : '请先取消它的置顶'
    ElMessage.warning(`${name}已置顶「${current.title}」。${step}，再置顶其他轮播。`)
    return
  }
  const timed = row.live?.startsAt || row.live?.endsAt
  const schedule = timed ? '原排期会被清除，取消置顶后也不会自动恢复。' : ''
  busy.value = true
  error.value = ''
  try {
    if (!await confirmAction({
      title: content.pinned ? '置顶这张轮播？' : '取消置顶？',
      message: content.pinned
        ? `「${title}」将立即排在${name}首页轮播的第一位，长期展示。${schedule}`
        : `「${title}」将按${name}原有播放顺序继续展示。如需停止展示，请选择「下线」。`,
      confirmText: content.pinned ? (timed ? '清除排期并置顶' : '确认置顶') : '确认取消置顶',
      danger: !!timed,
    })) return
    await promotions.save(row.cityCode, row, content, 'PUBLISH')
    ElMessage.success(content.pinned ? `已置顶到${name}首页` : '已取消置顶，轮播仍在展示')
    await list.load()
  } catch (e) { error.value = promotionError(e) }
  finally { busy.value = false }
}
async function changeState(row: Promotion, offline: boolean) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (offline) {
      if (!await confirmAction({ title: '下线轮播', message: `下线后，${cityName(row.cityCode)}首页会撤下「${displayTitle(row.live || row.draft)}」。`, confirmText: '确认下线', danger: true })) return
      await promotions.offline(row)
      ElMessage.success('轮播已下线')
    } else {
      const result = await promotions.save(row.cityCode, row, row.draft, 'PUBLISH')
      ElMessage.success(result.state === 'SCHEDULED' ? '已按计划发布' : '轮播已发布')
    }
    await list.load()
  } catch (e) { error.value = promotionError(e) }
  finally { busy.value = false }
}
function beginCopy(row: Promotion) { copying.value = row; destination.value = row.cityCode; copyError.value = '' }
async function copy() {
  if (!copying.value || !destination.value || busy.value) return
  busy.value = true
  copyError.value = ''
  try {
    const result = await promotions.copy(copying.value, destination.value)
    copying.value = null
    ElMessage.success('已复制为草稿')
    await edit(result)
  } catch (e) { copyError.value = promotionError(e) }
  finally { busy.value = false }
}
</script>

<template>
  <PageSection class="carousel-list" title="轮播排期" description="每个城市最多同时展示 12 张轮播。可将其中 1 张置顶，让客户打开首页时最先看到它。">
    <template #actions>
      <el-tooltip
        :content="list.filters.cityCode ? `调整${cityName(list.filters.cityCode)}的轮播展示顺序` : '按城市查看并调整轮播播放顺序'"
        placement="bottom"
      >
        <el-button :icon="Sort" @click="arrangement = true">调整播放顺序</el-button>
      </el-tooltip>
      <el-button type="primary" :icon="Plus" @click="edit()">新增轮播</el-button>
    </template>
    <div class="carousel-filters">
      <CityPicker v-model="list.filters.cityCode" placeholder="全部城市" @update:model-value="filter" />
      <el-select v-model="list.filters.state" clearable placeholder="全部状态" aria-label="筛选轮播状态" @change="filter">
        <el-option v-for="(label, key) in promotionStates" :key="key" :value="key" :label="label" />
      </el-select>
      <el-button v-if="list.filters.cityCode" :icon="Iphone" @click="preview = { city: list.filters.cityCode }">预览首页轮播</el-button>
    </div>
    <el-alert v-if="error" type="error" class="list-error" :title="error" show-icon @close="error = ''"><el-button link type="primary" @click="list.load(); error = ''">重新加载</el-button></el-alert>
    <PagedTable class="carousel-table" :items="rows" :total="list.total.value" :page="list.page.value" :size="list.size.value" :loading="list.loading.value" :error="list.error.value" row-key="key" empty-text="当前筛选条件下暂无轮播" @change-page="list.changePage" @change-size="list.changeSize" @retry="list.load">
      <el-table-column label="推广内容" min-width="250"><template #default="{ row }">
        <div class="slide-summary"><MediaPreview :url="row.content.imageUrl" :width="88" :height="50" />
          <div><button type="button" class="slide-title" @click="edit(row as Promotion)">{{ row.title }}</button>
          <small>{{ cityName(row.cityCode) }} · {{ row.content.layout === 'POSTER' ? '整张海报' : (row.content.layout === 'LEGACY' ? '原有版式' : '图文模板') }}</small></div>
        </div>
      </template></el-table-column>
      <el-table-column label="点击后前往" min-width="150"><template #default="{ row }"><div class="slide-cell slide-destination">
        <span>{{ row.destinationName || '待选择推广对象' }}</span><small>{{ row.destinationType }}</small>
      </div></template></el-table-column>
      <el-table-column label="状态与排期" min-width="176"><template #default="{ row }"><div class="slide-cell slide-status">
        <div><el-tag size="small" :type="row.statusTone">{{ row.statusText }}</el-tag>
          <el-tag v-if="row.pinned" type="primary" size="small">已置顶</el-tag>
          <small v-if="row.hasDraft" class="unpublished">有未发布的修改</small>
        </div>
        <small v-if="row.state === 'LIVE' && row.hasDraft">要调整置顶，请点「编辑」核对草稿</small>
        <small v-if="row.draft.pinned && !row.pinned" class="unpublished">发布后将置顶</small>
        <small v-if="row.pinned && !row.draft.pinned" class="unpublished">发布更新后将取消置顶</small>
        <small v-if="row.content.startsAt || row.content.endsAt">{{ row.content.startsAt ? formatDateTime(row.content.startsAt) : '立即开始' }} 至 {{ row.content.endsAt ? formatDateTime(row.content.endsAt) : '长期' }}</small>
        <small v-else-if="row.state === 'LIVE' && !row.issue">长期展示</small>
        <small v-if="row.issue" class="issue">{{ row.issue }}</small>
      </div></template></el-table-column>
      <el-table-column label="操作" min-width="240"><template #default="{ row }"><div class="row-actions">
        <el-button link type="primary" :disabled="busy" @click="edit(row as Promotion)">编辑</el-button>
        <el-button v-if="row.state === 'LIVE' && !row.issue" link type="primary" @click="preview = { city: row.cityCode, id: row.id }">预览</el-button>
        <el-button v-if="row.canPin" link type="primary" :disabled="busy" @click="togglePin(row as Promotion)">{{ row.pinned ? '取消置顶' : '置顶' }}</el-button>
        <el-button v-if="canPublish(row as Promotion)" link type="primary" :disabled="busy" @click="changeState(row as Promotion,false)">{{ row.hasDraft ? '发布更新' : '发布' }}</el-button>
        <el-button link :disabled="busy" @click="beginCopy(row as Promotion)">复制</el-button>
        <el-button v-if="canOffline(row as Promotion)" link type="danger" :disabled="busy" @click="changeState(row as Promotion,true)">下线</el-button>
        <DeleteDraftButton v-if="row.deletable" :name="displayTitle(row.draft)" :draft="row.state === 'DRAFT'"
                           :remove="() => promotions.remove(row as Promotion)" @refresh="list.load" />
      </div></template></el-table-column>
    </PagedTable>
    <LiveCarouselPreview v-if="preview" :city="preview.city" :city-name="cityName(preview.city)" :start-id="preview.id" @close="preview = null" />
    <PromotionOrder
      v-if="arrangement"
      :city="list.filters.cityCode"
      :city-name="list.filters.cityCode ? cityName(list.filters.cityCode) : ''"
      :suggested-cities="suggestedOrderCities"
      @close="arrangement = false"
      @saved="arrangement = false; list.load()"
    />
    <el-dialog :model-value="!!copying" title="复制轮播" width="min(400px, 95vw)" :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy" @close="copying = null">
      <el-form v-if="copying" label-position="top" @submit.prevent><el-form-item label="复制到城市"><CityPicker v-model="destination" width="100%" :disabled="busy" /></el-form-item></el-form>
      <p class="copy-hint">复制后可在草稿里调整推广对象和排期。</p>
      <el-alert v-if="copyError" type="error" :title="copyError" :closable="false" />
      <template #footer><el-button :disabled="busy" @click="copying = null">取消</el-button><el-button type="primary" :disabled="!destination" :loading="busy" @click="copy">复制为草稿</el-button></template>
    </el-dialog>
  </PageSection>
</template>

<style scoped>
.carousel-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 16px; }
.carousel-filters > .el-select { width: 150px; }
.list-error { margin-bottom: 12px; }
.slide-summary { display: flex; align-items: center; gap: 12px; }
.slide-summary > div:last-child, .slide-cell { display: grid; gap: 4px; min-width: 0; }
.slide-summary small, .slide-cell small, .copy-hint { font-size: 12px; color: var(--admin-text-secondary); line-height: 1.5; }
.slide-title { width: fit-content; padding: 0; border: 0; background: none; color: var(--admin-heading); font: inherit; font-weight: 600; line-height: 1.5; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
.slide-title:hover { color: var(--el-color-primary); }
.slide-status > div, .row-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 10px; }
.row-actions :deep(.el-button) { margin: 0; }
.slide-cell .issue { color: #995b09; }
.slide-cell .unpublished { color: var(--el-color-primary); }
.copy-hint { margin: 0 0 12px; }
.carousel-list :deep(.page-section__actions > .el-button) { margin: 0; }
.carousel-table { container-type: inline-size; }
@container (max-width: 815px) {
  .carousel-table :deep(.el-table__body-wrapper .el-scrollbar__view) { min-width: 100%; }
  .carousel-table :deep(.el-table__header-wrapper) { height: 0; overflow: hidden; }
  .carousel-table :deep(.el-table__body) { display: block; width: 100% !important; }
  .carousel-table :deep(.el-table__body colgroup) { display: none; }
  .carousel-table :deep(.el-table__body tbody) { display: block; }
  .carousel-table :deep(.el-table__row) { display: grid; grid-template-columns: minmax(0, 1fr); padding: 10px 0; border-bottom: 1px solid var(--admin-border); }
  .carousel-table :deep(.el-table__row td.el-table__cell) { padding: 3px 0; border: 0; }
  .slide-summary { gap: 8px; }
  .slide-summary .media-preview { max-width: 32%; }
  .slide-status, .slide-destination { display: flex; align-items: center; gap: 4px 8px; flex-wrap: wrap; }
  .slide-destination span::before { content: '点击后前往 '; color: var(--admin-text-secondary); font-size: 12px; }
  .row-actions { gap: 0 10px; }
  .row-actions :deep(.el-button) { min-height: 32px; }
}
@container (max-width: 230px) {
  .row-actions { justify-content: space-between; gap: 0 4px; }
  .row-actions :deep(.el-button) { padding-inline: 1px; }
}
@media (max-width: 480px) {
  .carousel-list :deep(.page-section__header), .carousel-list :deep(.page-section__body) { padding: 12px; }
  .carousel-filters > .el-select { width: 100%; }
}
</style>
