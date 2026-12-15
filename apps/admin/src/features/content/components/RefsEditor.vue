<script setup lang="ts">
/**
 * “内容中提到”：类型 + 关联业务对象（默认按名称远程搜索本城在 App 可见的对象，自动带出 ID 与展示名称；
 * 也支持单行切回“手填 ID”提前关联未上线草稿）+ 名称快照（可微调简称）。
 * 视频的第一项是视频挂的入口。refs 是父页面表单里的数组，这里只改数组元素本身的字段，行级搜索状态放组件内部以免误触 dirty。
 */
import { onBeforeUnmount, reactive, watch } from 'vue'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'

import type { RefType } from '../content-api'
import { LIMITS, REF_TYPE_LABELS, isUuid, newKey, refsProblem, type RefForm } from '../content-rules'
import { createRefTargetApi, type RefTargetApi, type RefTargetOption } from '../ref-targets'

const props = withDefaults(defineProps<{
  refs: RefForm[]
  cityCode?: string
  cityRequired?: boolean
  disabled?: boolean
  firstHint?: string
  api?: RefTargetApi
}>(), {
  cityCode: '',
  cityRequired: false,
  disabled: false,
  firstHint: undefined,
  api: undefined,
})

interface RowState {
  manual: boolean
  options: RefTargetOption[]
  /** 当前 options 对应的 "cityCode:type"（含带关键词搜索的结果），切城或切类型时据此清空旧候选。 */
  optionsContext: string
  /** 最近一次无关键词默认列表对应的 "cityCode:type"，用于下拉重开时判断是否需恢复默认列表。 */
  loadedContext: string
  /** 最近一次已完成同城可见性核验的 "cityCode:type:refId"，未变化时不重复发请求。 */
  checkedSignature: string
  loading: boolean
  error: string
  unavailableInCity: boolean
  searchSeq: number
  checkSeq: number
}

const TYPES = Object.keys(REF_TYPE_LABELS) as RefType[]
const defaultApi = createRefTargetApi(http)
const states = reactive<Record<string, RowState>>({})
let alive = true

onBeforeUnmount(() => {
  alive = false
})

function targetApi(): RefTargetApi {
  return props.api ?? defaultApi
}

function contextOf(type: RefType): string {
  return `${props.cityCode.trim()}:${type}`
}

function signatureOf(city: string, type: RefType, refId: string): string {
  return `${city}:${type}:${refId.trim().toLowerCase()}`
}

function stateOf(ref: RefForm): RowState {
  let state = states[ref.key]
  if (!state) {
    state = reactive<RowState>({
      manual: false,
      options: [],
      optionsContext: '',
      loadedContext: '',
      checkedSignature: '',
      loading: false,
      error: '',
      unavailableInCity: false,
      searchSeq: 0,
      checkSeq: 0,
    })
    states[ref.key] = state
  }
  return state
}

function truncateTitle(name: string): string {
  return Array.from(name.trim()).slice(0, LIMITS.refTitle).join('')
}

function visibleOptions(ref: RefForm): RefTargetOption[] {
  const state = stateOf(ref)
  const currentId = ref.refId.trim()
  if (!currentId) return state.options
  const normalized = currentId.toLowerCase()
  const matched = state.options.find((item) => item.id.toLowerCase() === normalized)
  if (matched) {
    if (matched.id === currentId) return state.options
    return state.options.map((item) => (item.id.toLowerCase() === normalized ? { ...item, id: currentId } : item))
  }
  return [
    {
      id: currentId,
      name: ref.title.trim() || currentId,
      detail: state.unavailableInCity ? '当前城市不可见' : null,
    },
    ...state.options,
  ]
}

async function searchRow(ref: RefForm, keyword: string): Promise<RefTargetOption[] | null> {
  const state = stateOf(ref)
  const seq = ++state.searchSeq
  state.error = ''
  if (props.cityRequired && !props.cityCode.trim()) {
    state.options = []
    state.optionsContext = ''
    state.loadedContext = ''
    state.loading = false
    return []
  }
  const ctx = contextOf(ref.type)
  state.loading = true
  try {
    const items = await targetApi().search(ref.type, props.cityCode, keyword)
    if (!alive || seq !== state.searchSeq) return null
    state.options = items
    state.optionsContext = ctx
    state.loadedContext = keyword.trim() ? '' : ctx
    return items
  } catch (failure) {
    if (alive && seq === state.searchSeq) {
      state.options = []
      state.optionsContext = ''
      state.loadedContext = ''
      state.error = errorMessage(failure)
    }
    return null
  } finally {
    if (alive && seq === state.searchSeq) state.loading = false
  }
}

function onDropdownOpen(ref: RefForm, open: boolean): void {
  if (!open) return
  const state = stateOf(ref)
  if (state.loadedContext !== contextOf(ref.type) || state.options.length === 0) {
    void searchRow(ref, '')
  }
}

async function verifyRowVisibility(ref: RefForm): Promise<void> {
  const state = stateOf(ref)
  const city = props.cityCode.trim()
  if (!city || !isUuid(ref.refId)) {
    state.checkSeq += 1
    state.checkedSignature = ''
    state.unavailableInCity = false
    return
  }
  const sig = signatureOf(city, ref.type, ref.refId)
  if (state.checkedSignature === sig) return
  const seq = ++state.checkSeq
  const ctx = contextOf(ref.type)
  let prefetched: RefTargetOption[] | undefined
  if (state.loadedContext === ctx) {
    prefetched = state.options
  } else {
    try {
      const initial = await targetApi().search(ref.type, city, '')
      if (!alive || seq !== state.checkSeq) return
      prefetched = initial
      if (state.searchSeq === 0) {
        state.options = initial
        state.optionsContext = ctx
        state.loadedContext = ctx
      }
    } catch {
      if (alive && seq === state.checkSeq) state.unavailableInCity = false
      return
    }
  }
  const visibility = await targetApi().checkCityVisibility(ref.type, city, ref.refId, prefetched)
  if (!alive || seq !== state.checkSeq) return
  if (visibility === 'unknown') {
    state.unavailableInCity = false
    return
  }
  state.checkedSignature = sig
  state.unavailableInCity = visibility === 'invisible'
}

function changeType(ref: RefForm, nextType: RefType): void {
  if (ref.type === nextType) return
  const state = stateOf(ref)
  const hadId = ref.refId.trim() !== ''
  ref.type = nextType
  state.searchSeq += 1
  state.checkSeq += 1
  state.options = []
  state.optionsContext = ''
  state.loadedContext = ''
  state.checkedSignature = ''
  state.error = ''
  state.unavailableInCity = false
  if (hadId) {
    ref.refId = ''
    if (!state.manual) ref.title = ''
  }
}

function chooseTarget(ref: RefForm, selectedId: string | undefined): void {
  const state = stateOf(ref)
  if (!selectedId) {
    ref.refId = ''
    ref.title = ''
    state.checkSeq += 1
    state.checkedSignature = ''
    state.unavailableInCity = false
    return
  }
  const option = visibleOptions(ref).find((item) => item.id === selectedId)
  if (!option) return
  const changed = option.id.trim().toLowerCase() !== ref.refId.trim().toLowerCase()
  const city = props.cityCode.trim()
  const fromCurrentOptions = state.optionsContext === contextOf(ref.type)
    && state.options.some((item) => item.id.toLowerCase() === option.id.toLowerCase())
  if (fromCurrentOptions) {
    state.checkSeq += 1
    state.checkedSignature = city ? signatureOf(city, ref.type, option.id) : ''
    state.unavailableInCity = false
  }
  ref.refId = option.id
  if (changed || !ref.title.trim()) {
    ref.title = truncateTitle(option.name)
  }
  if (!fromCurrentOptions) {
    void verifyRowVisibility(ref)
  }
}

function toggleManual(ref: RefForm): void {
  const state = stateOf(ref)
  state.manual = !state.manual
  if (!state.manual) {
    const trimmed = ref.refId.trim()
    if (ref.refId !== trimmed) ref.refId = trimmed
    if (isUuid(ref.refId)) void verifyRowVisibility(ref)
  }
}

function add(): void {
  props.refs.push({ key: newKey(), type: 'PRODUCT', refId: '', title: '' })
}

function move(index: number, offset: number): void {
  const target = index + offset
  if (target < 0 || target >= props.refs.length) return
  const [ref] = props.refs.splice(index, 1)
  if (ref) props.refs.splice(target, 0, ref)
}

function remove(index: number): void {
  const [removed] = props.refs.splice(index, 1)
  if (removed) delete states[removed.key]
}

watch(
  () => [props.cityCode, props.refs.map((ref) => `${ref.key}:${ref.type}:${ref.refId.trim()}`).join('|')] as const,
  () => {
    const activeKeys = new Set(props.refs.map((ref) => ref.key))
    for (const key of Object.keys(states)) {
      if (!activeKeys.has(key)) delete states[key]
    }
    for (const ref of props.refs) {
      const state = stateOf(ref)
      if (state.optionsContext && state.optionsContext !== contextOf(ref.type)) {
        state.searchSeq += 1
        state.options = []
        state.optionsContext = ''
        state.loadedContext = ''
      }
      void verifyRowVisibility(ref)
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="refs-editor">
    <div v-for="(ref, index) in refs" :key="ref.key" class="refs-editor__item" :data-testid="`ref-row-${index}`">
      <div class="refs-editor__row">
        <el-select
          :model-value="ref.type"
          :disabled="disabled"
          style="width: 120px"
          aria-label="关联类型"
          @update:model-value="(value: RefType) => changeType(ref, value)"
        >
          <el-option v-for="type in TYPES" :key="type" :label="REF_TYPE_LABELS[type]" :value="type" />
        </el-select>

        <el-input
          v-if="stateOf(ref).manual"
          v-model="ref.refId"
          :disabled="disabled"
          placeholder="稳定 ID（UUID）"
          style="width: 320px"
          data-testid="ref-manual-id"
          :class="{ 'refs-editor__bad': ref.refId.trim() !== '' && !isUuid(ref.refId) }"
        />
        <el-select
          v-else
          :model-value="ref.refId.trim() || undefined"
          filterable
          remote
          remote-show-suffix
          clearable
          :remote-method="(query: string) => searchRow(ref, query)"
          :loading="stateOf(ref).loading"
          :disabled="disabled || (cityRequired && !cityCode.trim())"
          :placeholder="cityRequired && !cityCode.trim() ? '请先在上方选择城市' : `搜索或选择${REF_TYPE_LABELS[ref.type]}`"
          :no-data-text="stateOf(ref).error ? '加载失败' : `${cityCode.trim() ? '本市' : ''}暂无可选${REF_TYPE_LABELS[ref.type]}`"
          :no-match-text="`没有匹配的${REF_TYPE_LABELS[ref.type]}`"
          aria-label="关联对象"
          popper-class="refs-editor-target-options"
          style="width: 320px"
          @update:model-value="(value: string | undefined) => chooseTarget(ref, value)"
          @visible-change="(open: boolean) => onDropdownOpen(ref, open)"
        >
          <el-option v-for="option in visibleOptions(ref)" :key="option.id" :label="option.name" :value="option.id">
            <div class="refs-editor__option">
              <span class="refs-editor__option-name">{{ option.name }}</span>
              <small v-if="option.detail" class="refs-editor__option-detail">{{ option.detail }}</small>
            </div>
          </el-option>
        </el-select>

        <el-input
          v-model="ref.title"
          :disabled="disabled"
          :maxlength="LIMITS.refTitle"
          placeholder="展示名称（选对象后自动带出）"
          style="width: 220px"
          data-testid="ref-title"
        />
        <el-button size="small" link :disabled="disabled" data-testid="ref-toggle-mode" @click="toggleManual(ref)">
          {{ stateOf(ref).manual ? '搜索选择' : '手填 ID' }}
        </el-button>
        <el-button size="small" link :disabled="disabled || index === 0" @click="move(index, -1)">上移</el-button>
        <el-button size="small" link type="danger" :disabled="disabled" @click="remove(index)">删除</el-button>
        <span v-if="index === 0 && firstHint" class="refs-editor__hint">{{ firstHint }}</span>
      </div>
      <div v-if="stateOf(ref).unavailableInCity || stateOf(ref).error" class="refs-editor__feedback">
        <span v-if="stateOf(ref).unavailableInCity" class="refs-editor__warning" data-testid="ref-city-warning">
          该{{ REF_TYPE_LABELS[ref.type] }}在当前城市不可见（可能跨城无供给、未上线或无有效场次），App 不会展示此卡片。
        </span>
        <span v-if="stateOf(ref).error" class="refs-editor__problem">{{ stateOf(ref).error }}</span>
      </div>
    </div>
    <div class="refs-editor__row">
      <el-button size="small" :disabled="disabled || refs.length >= LIMITS.refs" @click="add">加一项</el-button>
      <span class="refs-editor__hint">最多 {{ LIMITS.refs }} 项；按名称选择自动带出 ID，未上线草稿可点“手填 ID”预关联。</span>
    </div>
    <span v-if="refsProblem(refs)" class="refs-editor__problem">{{ refsProblem(refs) }}</span>
  </div>
</template>

<style scoped>
.refs-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.refs-editor__item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.refs-editor__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.refs-editor__option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.refs-editor__option-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.refs-editor__option-detail {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.refs-editor__feedback {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.refs-editor__hint {
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.refs-editor__warning {
  font-size: 12px;
  color: var(--el-color-warning-dark-2);
}

.refs-editor__problem {
  font-size: 12px;
  color: var(--el-color-danger);
}

.refs-editor__bad :deep(.el-input__wrapper) {
  box-shadow: 0 0 0 1px var(--el-color-danger) inset;
}
</style>
