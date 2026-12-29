<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Plus, Sort } from '@element-plus/icons-vue'
import DeleteDraftButton from '@/core/ops/DeleteDraftButton.vue'
import MediaPreview from '@/core/ops/MediaPreview.vue'
import { confirmAction } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import PagedTable from '@/core/ui/PagedTable.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { usePagedList } from '@/core/ui/use-paged-list'
import CityPicker from '@/features/content/components/CityPicker.vue'
import PromotionOrder from './PromotionOrder.vue'
import { displayTitle, promotionError, promotions, promotionStates, stateLabel, targetTypes, type Promotion, type PromotionFilters, type PromotionState } from './promotions'

const { cityName } = useCityNames()
const router = useRouter()
const route = useRoute()
const list = usePagedList(promotions.list, { cityCode: '', state: '' } as PromotionFilters)
const query = computed(() => ({ cityCode: list.filters.cityCode || undefined, state: list.filters.state || undefined }))
const arrangement = ref(false)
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
  <PageSection title="首页轮播" description="按城市管理客户首页展示的商品、活动和服务横幅。">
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
    </div>
    <el-alert v-if="error" type="error" class="list-error" :title="error" show-icon @close="error = ''"><el-button link type="primary" @click="list.load(); error = ''">重新加载</el-button></el-alert>
    <PagedTable :items="rows" :total="list.total.value" :page="list.page.value" :size="list.size.value" :loading="list.loading.value" :error="list.error.value" row-key="key" empty-text="当前筛选条件下暂无轮播" @change-page="list.changePage" @change-size="list.changeSize" @retry="list.load">
      <el-table-column label="推广内容" min-width="250"><template #default="{ row }">
        <div class="slide-summary"><MediaPreview :url="row.content.imageUrl" :width="88" :height="50" />
          <div><button type="button" class="slide-title" @click="edit(row as Promotion)">{{ row.title }}</button>
          <el-tag v-if="row.content.pinned" type="primary" size="small">固定首图</el-tag>
          <small>{{ cityName(row.cityCode) }} · {{ row.content.layout === 'POSTER' ? '整张海报' : (row.content.layout === 'LEGACY' ? '原有版式' : '图文模板') }}</small></div>
        </div>
      </template></el-table-column>
      <el-table-column label="点击后前往" min-width="150"><template #default="{ row }"><div class="slide-cell">
        <span>{{ row.destinationName || '待选择推广对象' }}</span><small>{{ row.destinationType }}</small>
      </div></template></el-table-column>
      <el-table-column label="状态与排期" min-width="176"><template #default="{ row }"><div class="slide-cell slide-status">
        <div><el-tag size="small" :type="row.statusTone">{{ row.statusText }}</el-tag><small v-if="row.hasDraft" class="unpublished">待发布修改</small></div>
        <small v-if="row.content.startsAt || row.content.endsAt">{{ row.content.startsAt ? formatDateTime(row.content.startsAt) : '立即开始' }} 至 {{ row.content.endsAt ? formatDateTime(row.content.endsAt) : '长期' }}</small>
        <small v-if="row.issue" class="issue">{{ row.issue }}</small>
      </div></template></el-table-column>
      <el-table-column label="操作" min-width="195"><template #default="{ row }"><div class="row-actions">
        <el-button link type="primary" :disabled="busy" @click="edit(row as Promotion)">编辑</el-button>
        <el-button v-if="canPublish(row as Promotion)" link type="primary" :disabled="busy" @click="changeState(row as Promotion,false)">{{ row.hasDraft ? '发布更新' : '发布' }}</el-button>
        <el-button v-if="canOffline(row as Promotion)" link :disabled="busy" @click="changeState(row as Promotion,true)">下线</el-button>
        <el-button link :disabled="busy" @click="beginCopy(row as Promotion)">复制</el-button>
        <DeleteDraftButton v-if="row.deletable" :name="displayTitle(row.draft)" :draft="row.state === 'DRAFT'"
                           :remove="() => promotions.remove(row as Promotion)" @refresh="list.load" />
      </div></template></el-table-column>
    </PagedTable>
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
</style>
