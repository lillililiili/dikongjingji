<script setup lang="ts">
import { ArrowLeft, ArrowRight, Close } from '@element-plus/icons-vue'
import { computed, reactive, ref, watch } from 'vue'

import { errorMessage } from '@/core/http/api-error'
import type { TopicSelection } from '../content-rules'
import { readTopicTarget, searchTopicTargets, type TopicDetail, type TopicKind, type TopicOption } from '../topic-targets'

const props = defineProps<{ kind: TopicKind, cityCode: string, limit: number, disabled: boolean }>()
const selected = defineModel<TopicSelection[]>({ required: true })
const label = computed(() => ({ ACTIVITY: '活动', VENUE: '场馆', ARTICLE: '图文', PRODUCT: '商品' })[props.kind])
const full = computed(() => selected.value.length >= props.limit)
const placeholder = computed(() => {
  if (!props.cityCode) return '请先选择城市'
  if (full.value) return '已达添加上限'
  return props.kind === 'ARTICLE' ? '搜索图文标题或发布方' : `搜索${label.value}名称`
})
const ids = computed(() => new Set(selected.value.map(item => item.id)))
const options = ref<TopicOption[]>([])
const loading = ref(false)
const problem = ref('')
const page = ref(1)
const hasMore = ref(false)
let keyword = ''
let revision = 0

async function search(query: string, nextPage = 1) {
  if (!props.cityCode || full.value) return
  const request = ++revision
  keyword = query.trim()
  page.value = nextPage
  loading.value = true
  problem.value = ''
  try {
    const result = await searchTopicTargets(props.kind, props.cityCode, keyword, nextPage)
    if (request !== revision) return
    options.value = result.items
    hasMore.value = result.hasMore
  } catch (error) {
    if (request !== revision) return
    options.value = []
    hasMore.value = false
    problem.value = errorMessage(error)
  } finally {
    if (request === revision) loading.value = false
  }
}

// 名称、可见性与加载状态不写入表单，回显不会把已保存的专题标为已修改。
interface Row extends TopicDetail { error?: string }
const rows = ref<Record<string, Row>>({})

async function resolve(item: TopicSelection, name = '') {
  const { id } = item
  const row = reactive<Row>({ name })
  rows.value[id] = row
  try {
    const detail = await readTopicTarget(props.kind, props.cityCode, id)
    if (rows.value[id] !== row || !ids.value.has(id)) return
    Object.assign(row, detail)
    // 只有新添加的商品自动选唯一商家，切城或编辑旧专题时保留原署名。
    if (!item.merchant && detail.merchants?.length === 1 && props.cityCode) {
      chooseMerchant(id, detail.merchants[0]!.organizationId)
    }
  } catch (error) {
    row.error = errorMessage(error)
  }
}

watch([() => props.cityCode, ids], async ([city, active], [previousCity], onCleanup) => {
  // 详情同时回填城市和关联项，先清理上一城市的候选，再读取新名称。
  if (city !== previousCity) {
    revision++
    options.value = []
    problem.value = ''
    loading.value = false
    hasMore.value = false
    page.value = 1
    if (city) rows.value = {}
  }
  for (const id of Object.keys(rows.value)) {
    if (!active.has(id)) delete rows.value[id]
  }
  if (!city) return
  let cancelled = false
  onCleanup(() => { cancelled = true })
  // 旧专题最多有 56 个关联，分批读取，避免一次发出全部请求。
  const missing = selected.value.filter(item => !rows.value[item.id])
  for (let i = 0; i < missing.length && !cancelled; i += 3) {
    await Promise.all(missing.slice(i, i + 3).map(item => resolve(item)))
  }
}, { immediate: true })

function add(id: string) {
  const option = options.value.find(o => o.id === id)
  if (!option || ids.value.has(id) || full.value || !props.cityCode || props.disabled || loading.value) return
  const item = { id }
  selected.value = [...selected.value, item]
  void resolve(item, option.name)
}

function chooseMerchant(id: string, organizationId: string) {
  const merchant = rows.value[id]?.merchants?.find(m => m.organizationId === organizationId)
  if (!merchant) return
  selected.value = selected.value.map(item => item.id === id
    ? { id, merchant: { organizationId, name: merchant.name } } : item)
}

function missingMerchant(item: TopicSelection) {
  const merchants = rows.value[item.id]?.merchants
  return item.merchant && merchants && !merchants.some(m => m.organizationId === item.merchant?.organizationId)
}

function move(index: number, step: number) {
  const items = selected.value.slice()
  const [item] = items.splice(index, 1)
  if (item) items.splice(index + step, 0, item)
  selected.value = items
}
</script>

<template>
  <div class="topic-items">
    <div class="topic-items__bar">
      <el-select
        :key="cityCode" :model-value="undefined" filterable remote remote-show-suffix
        :aria-label="`搜索${label}`" :disabled="disabled || !cityCode || full"
        :placeholder="placeholder" :remote-method="search" :loading="loading" @change="add"
      >
        <el-option v-for="o in options" :key="o.id" :value="o.id" :label="o.name" :disabled="ids.has(o.id)">
          <div class="topic-items__option">
            <span :title="o.name">{{ o.name }}</span>
            <small>{{ ids.has(o.id) ? '已添加' : o.detail }}</small>
          </div>
        </el-option>
        <template #empty>
          <div class="topic-items__empty">{{ loading ? '正在查询…' : problem ? '查询失败' : `没有匹配的${label}` }}</div>
        </template>
        <template v-if="!problem && (hasMore || page > 1)" #footer>
          <div class="topic-items__bar" @mousedown.prevent>
            <el-button size="small" :disabled="loading || page === 1" @click="search(keyword, page - 1)">上一页</el-button>
            第 {{ page }} 页
            <el-button size="small" :disabled="loading || !hasMore" @click="search(keyword, page + 1)">下一页</el-button>
          </div>
        </template>
      </el-select>
      <small>{{ selected.length }}/{{ limit }}</small>
      <small v-if="kind === 'PRODUCT'">App 标注“广告”，显示发布商家名称。</small>
      <span v-if="problem" class="warning">{{ problem }}
        <el-button link type="primary" @click="search(keyword, page)">重试</el-button>
      </span>
    </div>
    <div v-if="selected.length" class="topic-items__list" :class="{ products: kind === 'PRODUCT' }">
      <div v-for="(item, index) in selected" :key="item.id" class="topic-items__item">
        <span>{{ rows[item.id]?.name || (rows[item.id]?.error ? `第 ${index + 1} 项` : '加载中…') }}</span>
        <template v-if="kind === 'PRODUCT'">
          <el-select v-if="rows[item.id]?.merchants?.length" filterable aria-label="发布商家"
            :disabled="disabled || !cityCode" placeholder="选择发布商家" :model-value="item.merchant?.organizationId"
            @change="id => chooseMerchant(item.id, id)">
            <el-option v-if="item.merchant && missingMerchant(item)" disabled
              :value="item.merchant.organizationId" :label="item.merchant.name" />
            <el-option v-for="m in rows[item.id]?.merchants" :key="m.organizationId" :value="m.organizationId" :label="m.name" />
          </el-select>
          <span v-else-if="item.merchant">{{ item.merchant.name }}</span>
          <span v-if="missingMerchant(item)" class="warning">原商家在本城未售此商品</span>
        </template>
        <span v-if="rows[item.id]?.unavailable" class="warning">当前城市不可见</span>
        <span v-if="rows[item.id]?.error" class="warning">{{ rows[item.id]?.error }}
          <el-button link type="primary" :disabled="!cityCode" @click="resolve(item)">重试</el-button>
        </span>
        <div class="topic-items__actions">
          <template v-if="selected.length > 1">
            <el-button link :icon="ArrowLeft" title="前移" :aria-label="`前移第 ${index + 1} 项`"
              :disabled="disabled || index === 0" @click="move(index, -1)" />
            <el-button link :icon="ArrowRight" title="后移" :aria-label="`后移第 ${index + 1} 项`"
              :disabled="disabled || index === selected.length - 1" @click="move(index, 1)" />
          </template>
          <el-button link :icon="Close" title="移除" :aria-label="`移除第 ${index + 1} 项`"
            :disabled="disabled" @click="selected = selected.filter(s => s.id !== item.id)" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.topic-items { width: 100%; min-width: 0; }
.topic-items__bar, .topic-items__list, .topic-items__item, .topic-items__actions, .topic-items__option {
  display: flex;
  align-items: center;
  gap: 8px;
}
.topic-items__bar, .topic-items__list, .topic-items__item { flex-wrap: wrap; }
.topic-items__bar .el-select { width: min(100%, 320px); }
.topic-items__bar small, .topic-items__option small, .topic-items__empty { font-size: 12px; color: var(--admin-text-secondary); }
.topic-items__empty { text-align: center; padding: 10px; }
.topic-items__option { justify-content: space-between; }
.topic-items__option > * { overflow: hidden; text-overflow: ellipsis; }
.topic-items__option small { max-width: 45%; flex-shrink: 0; }
.topic-items__list { margin-top: 8px; }
.products { flex-direction: column; align-items: flex-start; }
.products .topic-items__item { width: min(100%, 560px); }
.products .topic-items__item > span:first-child { flex: 1 1 160px; }
.topic-items__item {
  max-width: 100%;
  box-sizing: border-box;
  padding: 4px 8px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  font-size: 13px;
  line-height: 20px;
  overflow-wrap: anywhere;
}
.topic-items__item .el-select { width: min(100%, 240px); }
.topic-items__actions { gap: 2px; }
.topic-items__actions .el-button { margin: 0; }
.warning { color: var(--el-color-warning-dark-2); font-size: 12px; }
</style>
