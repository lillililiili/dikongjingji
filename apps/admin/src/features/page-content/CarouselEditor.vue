<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ApiRequestError } from '@/core/http/api-error'
import { confirmAction } from '@/core/ui/feedback'
import PageSection from '@/core/ui/PageSection.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import CityPicker from '@/features/content/components/CityPicker.vue'
import CarouselPreview from './CarouselPreview.vue'
import PromotionArtwork from './PromotionArtwork.vue'
import PromotionHistory from './PromotionHistory.vue'
import PromotionTargetPicker from './PromotionTargetPicker.vue'
import { beijingInput, beijingInstant, blankPromotion, formProblems, liveSlides, promotionError, promotions, stateLabel,
  selectTarget, type FormProblems, type Promotion, type SaveAction, type TargetOption, type TargetType } from './promotions'

const route = useRoute()
const router = useRouter()
const { cityName } = useCityNames()
const itemId = String(route.params.id || '')
const city = ref(String(route.params.city || route.query.cityCode || ''))
const row = ref<Promotion | null>(null)
const content = ref(blankPromotion())
const previousSchedule = ref<{ startsAt: string | null; endsAt: string | null }>()
function setPinned(value: boolean | string | number) {
  if (value) {
    previousSchedule.value = { startsAt: content.value.startsAt, endsAt: content.value.endsAt }
    content.value.startsAt = null
    content.value.endsAt = null
  } else if (previousSchedule.value) {
    Object.assign(content.value, previousSchedule.value)
    previousSchedule.value = undefined
  }
}
// An unpublished draft has no live position. Keep its preview independent of the published carousel.
const position = ref<{ index: number; count: number }>()
watch(row, async (current, _, onCleanup) => {
  position.value = undefined
  if (current?.state !== 'LIVE' || current.issue || current.hasDraft) return
  let active = true
  onCleanup(() => { active = false })
  try {
    const slides = liveSlides((await promotions.order(current.cityCode)).items)
    const index = slides.findIndex(item => item.id === current.id && item.version === current.version)
    if (active && index >= 0) position.value = { index, count: slides.length }
  } catch { /* Order is optional when editing a single slide. */ }
})
const selected = ref<TargetOption | null>(null)
const view = ref<'edit' | 'preview'>('edit')
const attempted = ref<SaveAction | null>(null)
const serverErrors = ref<FormProblems>({})
const errors = computed<FormProblems>(() => ({
  ...(attempted.value ? formProblems(city.value, content.value, attempted.value) : {}), ...serverErrors.value,
}))
const loading = ref(false)
const busy = ref<SaveAction | null>(null)
const uploading = ref(false)
const problem = ref('')
const stale = ref(false)
const history = ref(false)
const writing = computed(() => !!busy.value || uploading.value)
const formEl = ref<HTMLElement>()
const signature = computed(() => JSON.stringify([city.value, content.value]))
const baseline = ref(signature.value)
const dirty = computed(() => baseline.value !== signature.value)
watch(signature, () => { serverErrors.value = {} })
const alreadyPublished = computed(() => !!row.value && ['SCHEDULED', 'LIVE'].includes(row.value.state)
  && !row.value.hasDraft && !dirty.value)
const starts = computed({ get: () => beijingInput(content.value.startsAt), set: (v: string) => { content.value.startsAt = beijingInstant(v) } })
const ends = computed({ get: () => beijingInput(content.value.endsAt), set: (v: string) => { content.value.endsAt = beijingInstant(v) } })
const publishLabel = computed(() => {
  if (content.value.startsAt && Date.parse(content.value.startsAt) > Date.now()) return '按排期发布'
  if (row.value?.state === 'OFFLINE' || row.value?.state === 'EXPIRED') return '重新发布'
  return row.value?.live ? '发布更新' : '立即发布'
})
const listRoute = computed(() => ({ name: 'home-carousel', query: { cityCode: route.query.cityCode || undefined, state: route.query.state || undefined } }))
function setRow(value: Promotion) {
  row.value = value
  previousSchedule.value = undefined
  city.value = value.cityCode
  const previous = selected.value
  content.value = { ...value.draft }
  selected.value = value.draft.targetId ? {
    id: value.draft.targetId, name: value.targetName || value.draft.title || '已选对象',
    imageUrl: previous?.id === value.draft.targetId ? previous.imageUrl : null, detail: null,
  } : null
  attempted.value = null
  stale.value = false
  problem.value = ''
  baseline.value = signature.value
}
async function load() {
  if (!itemId) return
  loading.value = true
  problem.value = ''
  try { setRow(await promotions.one(String(route.params.city), itemId)) }
  catch (e) { problem.value = promotionError(e) }
  finally { loading.value = false }
}
function changeTarget(type: TargetType, option: TargetOption | null) {
  content.value = selectTarget(content.value, selected.value, type, option)
  selected.value = option
}
function changeCity(value: string) {
  if (city.value === value) return
  city.value = value
  changeTarget(content.value.targetType, null)
}
async function discard() {
  return !dirty.value || await confirmAction({ title: '放弃未保存的修改？', message: '本次编辑的内容尚未保存。', confirmText: '放弃修改' })
}
async function canLeave() {
  if (writing.value) {
    ElMessage.info(uploading.value ? '图片正在上传，完成后即可离开' : '轮播正在保存，完成后即可离开')
    return false
  }
  return discard()
}
onBeforeRouteLeave(canLeave)
onBeforeRouteUpdate(async (to, from) => to.path === from.path || await canLeave())
function unloading(e: BeforeUnloadEvent) {
  if (dirty.value || writing.value) { e.preventDefault(); e.returnValue = '' }
}
onMounted(() => { window.addEventListener('beforeunload', unloading); void load() })
onBeforeUnmount(() => window.removeEventListener('beforeunload', unloading))
async function reload() { if (await discard()) await load() }

async function focusField(fieldName: string) {
  view.value = 'edit'
  await nextTick()
  const field = formEl.value?.querySelector<HTMLElement>(`[data-promotion-field="${fieldName}"]`)
  field?.scrollIntoView?.({ block: 'center' })
  field?.querySelector<HTMLElement>('input, textarea, button')?.focus({ preventScroll: true })
}

async function save(action: SaveAction) {
  if (busy.value || uploading.value || stale.value) return
  serverErrors.value = {}
  attempted.value = action
  const first = Object.keys(errors.value)[0]
  if (first) {
    await focusField(first)
    return
  }
  busy.value = action
  problem.value = ''
  try {
    const result = await promotions.save(city.value, row.value, { ...content.value }, action)
    setRow(result)
    ElMessage.success(action === 'DRAFT' ? '草稿已保存' : (result.state === 'SCHEDULED' ? '已按计划发布' : '轮播已发布'))
    if (!itemId) {
      busy.value = null
      await router.replace({ name: 'home-carousel-edit', params: { city: result.cityCode, id: result.id }, query: route.query })
    }
  } catch (e) {
    const fields: Record<string, keyof FormProblems> = {
      OPS_PROMOTION_TARGET: 'target', OPS_PROMOTION_PICTURE: 'image', OPS_PROMOTION_SCHEDULE: 'schedule', OPS_PROMOTION_LIMIT: 'schedule',
    }
    const field = e instanceof ApiRequestError ? fields[e.code] : undefined
    if (field) {
      serverErrors.value = { [field]: promotionError(e) }
      busy.value = null
      await focusField(field)
    } else { problem.value = promotionError(e) }
    stale.value = e instanceof ApiRequestError && (e.code.includes('VERSION_CONFLICT') || e.status === 412)
  } finally { busy.value = null }
}
function restored(item: Promotion) { setRow(item); history.value = false }
</script>

<template>
  <PageSection class="carousel-editor" :title="itemId ? '编辑轮播' : '新增轮播'">
    <template #actions>
      <el-tag v-if="row" effect="plain" :type="row.issue && row.state === 'LIVE' ? 'warning' : undefined">{{ stateLabel(row) }}</el-tag>
      <el-button v-if="row && !row.deletable" :disabled="!!busy || uploading" @click="history = true">已发布版本</el-button>
      <el-button :disabled="writing" @click="router.push(listRoute)">返回轮播列表</el-button>
    </template>
    <el-alert v-if="problem" class="editor-alert" type="error" :closable="false" :title="problem" show-icon>
      <el-button v-if="itemId && (!row || stale)" link type="primary" @click="reload">读取最新版本</el-button>
    </el-alert>
    <div v-if="loading" v-loading="true" class="editor-loading" />
    <template v-else-if="row || !itemId">
      <el-alert v-if="row?.issue" class="editor-alert" type="warning" :title="row.issue" :closable="false" show-icon />
      <div class="editor-mode"><el-radio-group v-model="view" aria-label="编辑器视图" size="small"><el-radio-button value="edit">编辑</el-radio-button><el-radio-button value="preview">预览</el-radio-button></el-radio-group></div>
      <div class="editor-layout" :class="'mode-'+view">
        <div ref="formEl" class="editor-fields" :inert="writing">
          <el-form label-position="top" :disabled="!!busy" @submit.prevent>
            <section class="form-group"><h2>推广内容</h2>
              <el-form-item label="投放城市" :error="errors.city" data-promotion-field="city">
                <CityPicker :model-value="city" :disabled="!!row" width="100%" @update:model-value="changeCity" />
              </el-form-item>
              <PromotionTargetPicker :city="city" :type="content.targetType" :starts-at="content.startsAt" :selected="selected" :error="errors.target"
                @change-type="changeTarget($event, null)" @choose="changeTarget(content.targetType, $event)" @resolved="selected = $event" />
            </section>
            <section class="form-group"><h2>轮播画面</h2><PromotionArtwork v-model="content" :errors="errors" :legacy="row?.draft.layout === 'LEGACY'" :target-image="selected?.imageUrl" @uploading="uploading = $event" /></section>
            <section class="form-group schedule" data-promotion-field="schedule"><h2>展示时间 <small>北京时间</small></h2>
              <el-checkbox v-model="content.pinned" :disabled="!!busy" @change="setPinned">置顶到本市首页轮播第一张</el-checkbox>
              <p v-if="content.pinned">发布后立即长期展示。每个城市只能置顶 1 张。<strong v-if="previousSchedule?.startsAt || previousSchedule?.endsAt">保存后将清除原排期。</strong></p>
              <div v-else class="schedule-grid">
                <label>开始时间<input type="datetime-local" v-model="starts" :disabled="!!busy"><small>留空立即开始</small></label>
                <label>结束时间<input type="datetime-local" v-model="ends" :disabled="!!busy"><small>留空长期展示</small></label>
              </div>
              <p v-if="errors.schedule" role="alert">{{ errors.schedule }}</p>
            </section>
          </el-form>
        </div>
        <aside class="editor-preview"><CarouselPreview :content="content" :city="city" :city-name="city ? cityName(city) : ''" :target-name="selected?.name"
          :unpublished="dirty || !row || row.state === 'DRAFT' || row.hasDraft" v-bind="!dirty && position ? position : {}" /></aside>
      </div>
      <footer class="editor-actions"><span v-if="dirty">有未保存的修改</span><span v-else-if="row?.hasDraft && row.live">有待发布的修改</span>
        <div><el-button :loading="busy === 'DRAFT'" :disabled="writing || stale || (!!row && !dirty)" @click="save('DRAFT')">保存草稿</el-button>
        <el-button type="primary" :loading="busy === 'PUBLISH'" :disabled="writing || stale || alreadyPublished" @click="save('PUBLISH')">{{ publishLabel }}</el-button></div>
      </footer>
    </template>
    <PromotionHistory v-if="row && history" :item="row" :has-local-edits="dirty" :city-name="cityName(city)" @close="history = false" @restored="restored" />
  </PageSection>
</template>

<style scoped>
/* Element Plus' unconstrained el-main otherwise intercepts sticky positioning as an empty scroll container. */
:global(.layout__main:has(.carousel-editor)) { overflow: visible; }
.editor-alert { margin-bottom: 16px; }
.editor-loading { min-height: 240px; }
.editor-layout { display: grid; grid-template-columns: minmax(320px, 1.2fr) minmax(340px, 1fr); align-items: start; gap: clamp(18px,3vw,40px); max-width: 1280px; }
.editor-fields, .editor-preview { min-width: 0; }
.editor-preview { position: sticky; top: 8px; }
.form-group { padding: 4px 0 8px; border-bottom: 1px solid var(--admin-border-subtle); margin-bottom: 18px; }
.form-group:last-child { border: 0; }
.form-group h2 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 14px; font-size: 15px; color: var(--admin-heading); }
.form-group h2 small, .schedule label small { font-size: 12px; font-weight: 400; color: var(--admin-text-secondary); }
.form-group :deep(.el-form-item__label) { line-height: 1.4; margin-bottom: 6px; }
.schedule-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.schedule-grid label { display: grid; gap: 6px; min-width: 0; font-size: 13px; }
.schedule input { width: 100%; min-width: 0; box-sizing: border-box; min-height: 32px; border: 1px solid var(--admin-border); border-radius: 4px; padding: 4px 7px; font: inherit; color: var(--admin-text); background: #fff; }
.schedule p { margin: 4px 0; color: var(--admin-text-secondary); font-size: 13px; line-height: 1.6; }
.schedule p strong { color: #995b09; }
.schedule p[role="alert"] { color: var(--el-color-danger); }
.editor-actions { position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; justify-content: flex-end; gap: 12px; background: #fff; border-top: 1px solid var(--admin-border-subtle); padding: 10px 0; }
.editor-actions span { margin-right: auto; font-size: 12px; color: var(--admin-text-secondary); }
.editor-mode { display: none; }
@media (max-width: 1080px) { .editor-layout { display: block; }.editor-preview { position: static; max-width: 530px; }.editor-mode { display: block; margin: 0 0 16px; }.mode-edit .editor-preview, .mode-preview .editor-fields { display: none; }.editor-actions { margin-top: 16px; } }
@media (max-width: 640px) { .schedule-grid { grid-template-columns: 1fr; }.editor-actions { flex-wrap: wrap; } }
</style>
