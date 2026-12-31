<script setup lang="ts">
import { Refresh, Search } from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction, notifyRecorded, showError, type ConfirmOptions } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import { useNarrowScreen } from '@/core/ui/use-narrow-screen'

import SelectionEntryDialog from './SelectionEntryDialog.vue'
import {
  coverKinds, createSelectionApi, publishingKinds, statuses, topics, type Desk, type Item, type Source, type Status, type Topic,
} from './selection-api'
import { authorized, autoPublishAdvice, canWithdraw, coverAdvice, reviewAdvice, selectionLinks, statusLabel, statusTone } from './selection-rules'

const api = createSelectionApi(http)
const desk = ref<Desk>()
const section = ref<'items' | 'sources'>('items')
const topic = ref<Topic | ''>('')
const status = ref<Status | ''>('')
const selectedId = ref('')
const form = ref<{ mode: 'source' | 'material', item?: Item }>()
const failure = ref('')
const loading = ref(false)
const writing = ref(false)
const busy = computed(() => loading.value || writing.value)
const narrow = useNarrowScreen()
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
const selected = computed(() => desk.value?.items.find(row => row.id === selectedId.value)
  ?? (narrow.value ? undefined : desk.value?.items[0]))
const detailOnly = computed(() => narrow.value && section.value === 'items' && !!selected.value)
const sourceMap = computed(() => new Map(desk.value?.sources.map(row => [row.id, row])))
const origin = computed(() => selected.value?.sourceId ? sourceMap.value.get(selected.value.sourceId) : undefined)
const links = computed(() => selected.value ? selectionLinks(selected.value, origin.value) : [])
const hasSource = computed(() => desk.value?.sources.some(row => authorized(row, now.value)))
const description = computed(() => {
  const d = desk.value
  if (!d) return ''
  const info = [d.webEnabled ? '全网检索' : '授权来源检索']
  info.push(' · 近 30 天，优先近 7 天。')
  if (!d.autoPublish) info.push('试跑模式，结果仅在后台展示。')
  else info.push((d.coverReady ? '' : '支持纯文字。') + autoPublishAdvice)
  if (!d.ready) info.push('通义千问尚未接入，暂不能检索。')
  else if (!d.webEnabled && !d.canSearch && !hasSource.value) info.push('当前没有可检索的授权来源。')
  if (d.ready && !d.canSearch && (d.webEnabled || hasSource.value)) info.push('当前账号暂不能发起检索。')
  if (!d.canManage) info.push('当前账号无来源管理、供稿和撤回权限。')
  return info.join('')
})

function modeLabel(row: Item) {
  const kind = row.publishingKind ? publishingKinds[row.publishingKind] : ''
  if (row.mode === 'WEB') return kind || '全网编稿'
  const name = row.sourceId && sourceMap.value.get(row.sourceId)?.name
  return (kind || '授权供稿') + (name ? ' · ' + name : '')
}

async function load(page = 1, retain = false) {
  loading.value = true
  failure.value = ''
  if (!retain) selectedId.value = ''
  try {
    let result = await api.list(topic.value, status.value, page, 20)
    const last = Math.max(1, Math.ceil(result.total / result.size))
    if (page > last) result = await api.list(topic.value, status.value, last, 20)
    desk.value = result
    now.value = Date.now()
  } catch (error) {
    failure.value = errorMessage(error)
  } finally {
    loading.value = false
  }
}

function refresh() {
  return load(desk.value?.page ?? 1, true)
}

onMounted(() => {
  void load()
  timer = setInterval(() => { now.value = Date.now() }, 30_000)
})
onBeforeUnmount(() => clearInterval(timer))

async function perform(options: ConfirmOptions, write: () => Promise<void>, message: string) {
  if (busy.value || failure.value) return
  writing.value = true
  try {
    if (!await confirmAction(options)) return
    await write()
    notifyRecorded(message)
    await refresh()
  } catch (error) {
    showError(error)
  } finally {
    writing.value = false
  }
}

function search() {
  if (!desk.value?.canSearch) return
  const { webEnabled, autoPublish } = desk.value
  const combined = webEnabled && hasSource.value
  const scope = webEnabled ? '全网' : '授权来源'
  const amount = combined ? '全网和授权来源各检索 10 次，最多 20 次。每组' : '本轮检索 10 次，'
  const verify = '本地校验未通过的简讯可在终审前修正一次。' + reviewAdvice + '按实际调用计费。'
  const outcome = autoPublish ? autoPublishAdvice : '本轮试跑不发布到 App。'
  return perform({
    title: combined ? '发起两组联网检索？' : '发起通义千问' + scope + '检索？',
    message: amount + '低空经济和无人机各 4 次，机器人 2 次。' + coverAdvice(desk.value) + verify + outcome + '稍后刷新查看结果。',
    confirmText: '开始检索',
  }, api.search, '提交检索，请稍后刷新记录')
}

function revoke(source: Source) {
  if (!desk.value?.canManage || !source.active) return
  return perform({
    title: '撤销来源授权？', danger: true, confirmText: '撤销授权',
    message: '将停止使用“' + source.name + '”（' + source.domain + '），并立即撤回该来源已发布的全部选稿。独立全网稿件不受影响。',
  }, () => api.revoke(source.id), '撤销授权')
}

function withdraw(row: Item) {
  if (!desk.value?.canManage || !canWithdraw(row)) return
  return perform({
    title: '撤回稿件？', danger: true, confirmText: '确认撤回',
    message: '《' + (row.generatedTitle || row.title) + '》将停止发布。如已上线，App 将不再展示这篇资讯。',
  }, () => api.withdraw(row.id), '撤回稿件')
}

function saved() {
  if (form.value?.mode === 'material') {
    topic.value = ''
    status.value = ''
    section.value = 'items'
  }
  form.value = undefined
  void load()
}
</script>

<template>
  <PageSection v-loading="loading" title="AI 选稿" :description="failure ? '' : description">
    <template #actions>
      <el-button :icon="Refresh" :disabled="busy" @click="refresh">刷新记录</el-button>
      <template v-if="desk && !failure && !detailOnly">
        <el-button v-if="desk.canManage && hasSource" :disabled="busy" @click="form = { mode: 'material' }">登记供稿</el-button>
        <el-button v-if="desk.canManage && section === 'sources'" type="primary" :disabled="busy"
          @click="form = { mode: 'source' }">登记来源</el-button>
        <el-button v-if="section === 'items'" type="primary" :icon="Search"
          :disabled="busy || !desk.canSearch" @click="search">联网检索</el-button>
      </template>
    </template>

    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon>
      <el-button link type="primary" :disabled="busy" @click="refresh">重新加载</el-button>
    </el-alert>
    <template v-else-if="desk">
      <el-tabs v-model="section">
        <el-tab-pane label="选稿记录" name="items" />
        <el-tab-pane label="授权供稿" name="sources" />
      </el-tabs>

      <template v-if="section === 'items'">
        <div v-if="!detailOnly" class="tools">
          <div class="counts">
            <span>近 7 天检索</span>
            <span v-for="(label, key) in topics" :key="key">{{ label }} <b>{{ desk.counts[key] }}</b> 次</span>
          </div>
          <el-select v-model="topic" aria-label="选题方向" placeholder="全部方向" clearable :empty-values="[undefined, null, '']"
            value-on-clear="" :disabled="busy" @change="load()">
            <el-option v-for="(label, key) in topics" :key="key" :value="key" :label="label" />
          </el-select>
          <el-select v-model="status" aria-label="处理状态" placeholder="全部状态" clearable :empty-values="[undefined, null, '']"
            value-on-clear="" :disabled="busy" @change="load()">
            <el-option v-for="(label, key) in statuses" :key="key" :value="key" :label="label" />
          </el-select>
        </div>
        <el-empty v-if="!desk.items.length" :description="topic || status ? '没有符合筛选条件的记录' : '还没有选稿记录'">
          <el-button v-if="topic || status" :disabled="busy" @click="topic = ''; status = ''; load()">清除筛选</el-button>
        </el-empty>

        <div v-else class="split">
          <div v-if="!narrow || !selected" :key="desk.page" class="list">
            <button v-for="row in desk.items" :key="row.id" class="entry" :aria-pressed="selected?.id === row.id"
              :disabled="busy" @click="selectedId = row.id">
              <span class="meta">
                <span>{{ topics[row.topic] }}</span>
                <span :class="['state', statusTone(row)]">{{ statusLabel(row) }}</span>
              </span>
              <strong>{{ row.generatedTitle || row.title }}</strong>
              <span class="meta">
                <span>{{ modeLabel(row) }}</span>
                <time>{{ formatDateTime(row.createdAt) }}</time>
              </span>
            </button>
          </div>
          <article v-if="selected" :key="selected.id">
            <el-button v-if="narrow" link type="primary" class="back" @click="selectedId = ''">返回列表</el-button>
            <div class="meta">
              <span :class="['state', statusTone(selected)]">{{ statusLabel(selected) }}</span>
              <span>{{ selected.status === 'PUBLISHED' ? 'App 发现 · 资讯' : '仅后台可见' }}</span>
            </div>
            <h2>{{ selected.generatedTitle || selected.title }}</h2>
            <div class="details">
              <span>{{ topics[selected.topic] }}</span>
              <span>{{ modeLabel(selected) }}</span>
              <time>{{ formatDateTime(selected.createdAt) }}</time>
            </div>
            <div v-if="selected.coverKind || selected.originalAuthor || selected.imageCredit" class="credits">
              <span v-if="selected.originalAuthor">原作者 · {{ selected.originalAuthor }}</span>
              <span v-if="selected.coverKind === 'TEXT_ONLY'">{{ coverKinds.TEXT_ONLY }}</span>
              <span v-else-if="selected.coverKind">配图 · {{ coverKinds[selected.coverKind] }}</span>
              <span v-if="selected.imageCredit">图片署名 · {{ selected.imageCredit }}</span>
            </div>
            <div v-if="selected.generatedTitle && selected.generatedTitle !== selected.title" class="subject">
              <span>原选题</span> {{ selected.title }}
            </div>
            <div class="links">
              <template v-for="link in links" :key="link.label">
                <a v-if="link.href" :href="link.href" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">
                  {{ link.label }} · {{ link.domain }}
                </a>
                <span v-else>{{ link.label }}链接不可用</span>
              </template>
            </div>
            <p v-if="selected.summary && selected.publishingKind !== 'REPRINT'" class="summary">{{ selected.summary }}</p>
            <p v-if="selected.reason" class="note">{{ selected.reason }}</p>
            <template v-if="selected.mode === 'LICENSED' && selected.status === 'FOUND'">
              <p v-if="!authorized(origin, now)">来源授权无效，无法补充供稿。</p>
              <p v-else>该线索尚缺授权原件，搜索摘要不能直接发布。</p>
              <el-button v-if="desk.canManage && links[0]?.href && authorized(origin, now)" type="primary"
                :disabled="busy" @click="form = { mode: 'material', item: selected }">补充授权原件</el-button>
            </template>
            <el-button v-if="desk.canManage && canWithdraw(selected)" type="danger" plain :disabled="busy"
              @click="withdraw(selected)">撤回稿件</el-button>
          </article>
        </div>
        <el-pagination v-if="desk.total && (!narrow || !selected)" :total="desk.total" :page-size="desk.size"
          :current-page="desk.page" :layout="narrow ? 'total, prev, next' : 'total, prev, pager, next'"
          :disabled="busy" @current-change="load($event)" />
      </template>
      <template v-else>
        <el-empty v-if="!desk.sources.length" description="暂无授权供稿来源" />
        <div v-for="row in desk.sources" :key="row.id" class="source">
          <div><strong>{{ row.name }}</strong><div>{{ row.domain }}</div></div>
          <div>凭证编号<div>{{ row.licenseRef || '—' }}</div></div>
          <div>自动供稿权限<div>{{ row.allowReprint ? '可转载原文' : '仅摘要' }} · {{ row.allowOriginalImage ? '可用原图' : '不可用原图' }}</div></div>
          <div>授权到期（北京）<div>{{ formatDateTime(row.expiresAt) }}</div></div>
          <span>{{ !row.active ? '已撤销' : authorized(row, now) ? '有效' : '已到期' }}</span>
          <el-button v-if="row.active && desk.canManage" type="danger" link :disabled="busy" @click="revoke(row)">撤销授权</el-button>
        </div>
      </template>
      <SelectionEntryDialog v-if="form && desk.canManage" :mode="form.mode" :item="form.item" :desk="desk"
        @close="form = undefined" @saved="saved" />
    </template>
  </PageSection>
</template>

<style scoped>
.tools, .counts, .meta, .details, .credits { display: flex; gap: 8px 14px; align-items: center; flex-wrap: wrap; }
.tools { margin-bottom: 14px; }
.tools .el-select { width: 140px; }
.counts { margin-right: auto; font-size: 13px; }
.counts b, strong { color: var(--admin-heading); }
.split { display: grid; grid-template-columns: minmax(290px, 37%) minmax(0, 1fr); border: 1px solid var(--admin-border); }
.list { max-height: max(360px, calc(100dvh - 340px)); overflow-y: auto; border-right: 1px solid var(--admin-border); }
.entry { display: block; width: 100%; padding: 14px 16px; text-align: left; font: inherit; cursor: pointer;
  border: 0; border-bottom: 1px solid var(--admin-border-subtle); background: white; overflow-wrap: anywhere; }
.entry:hover { background: var(--admin-surface-muted); }
.entry[aria-pressed="true"] { background: var(--el-color-primary-light-9); box-shadow: inset 3px 0 var(--el-color-primary); }
.entry strong { display: block; margin: 5px 0; line-height: 1.5; }
.meta, .details, .source { font-size: 13px; color: var(--el-text-color-secondary); }
.meta { justify-content: space-between; }
.state { font-weight: 600; }
.PUBLISHED { color: #147450; }
.BLOCKED { color: #a55606; }
.FOUND, .PROCESSING, .READY, .TRIAL, a { color: var(--el-color-primary); }
article { min-width: 0; padding: 22px; overflow-wrap: anywhere; line-height: 1.65; }
article h2 { margin: 14px 0 6px; font-size: 19px; line-height: 1.5; }
article p { margin: 16px 0; white-space: pre-wrap; }
article .el-button { margin-top: 12px; }
article .back { margin: 0 0 12px; }
.subject { margin-bottom: 10px; }
.subject span { margin-right: 6px; color: var(--el-text-color-secondary); }
.links { display: flex; flex-wrap: wrap; gap: 8px 20px; font-size: 13px; }
.links a { min-width: 0; text-underline-offset: 3px; }
.links span { color: var(--el-text-color-secondary); }
.details, .credits { margin-bottom: 10px; }
.credits { color: var(--el-text-color-regular); font-size: 13px; line-height: 1.6; }
a { font-size: 13px; }
.summary { padding: 14px; background: var(--admin-surface-muted); }
.note { border-left: 3px solid var(--admin-border); padding-left: 12px; }
.source { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr) minmax(128px, 2fr) 164px 62px 72px; align-items: center;
  gap: 12px; border-bottom: 1px solid var(--admin-border-subtle); padding: 14px 0; line-height: 1.65; overflow-wrap: anywhere; }
.source > div > div { color: var(--el-text-color-regular); }
.el-pagination { margin-top: 16px; justify-content: flex-end; }
@media (max-width: 960px) {
  :deep(.page-section__actions .el-button) { margin-left: 0; }
  .split, .source { display: block; }
  .list { border: 0; }
  article { padding: 14px; }
  .links { flex-direction: column; align-items: flex-start; }
  .counts { flex-basis: 100%; }
  .tools .el-select { flex: 1; min-width: 100px; }
  .source > div { margin-bottom: 6px; }
  .source > button { margin-left: 16px; }
}
</style>
