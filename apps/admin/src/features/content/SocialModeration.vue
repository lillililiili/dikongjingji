<script setup lang="ts">
import { Refresh, Search } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { useNarrowScreen } from '@/core/ui/use-narrow-screen'
import { usePagedList } from '@/core/ui/use-paged-list'
import {
  ACTIONS, AUTHOR_TYPES, REASONS, createModerationApi, moderationActions, workLocation,
  type ModerationAction, type ModerationPage, type QueueEntry, type QueueFilter, type QueueTab,
} from './social-api'

const narrow = useNarrowScreen()
const route = useRoute()
const router = useRouter()
const api = createModerationApi(http)
const queue = usePagedList<QueueEntry, QueueFilter>(api.list, { tab: 'pending', subject: '', keyword: '' })
const pending = computed(() => (queue.last.value as ModerationPage | null)?.pendingCount)
const busy = ref('')
const comments = computed(() => queue.filters.tab === 'comments')
const tab = (value: unknown): QueueTab => value === 'closed' || value === 'comments' ? value : 'pending'
const entry = (row: unknown) => row as QueueEntry
const emptyText = computed(() => {
  if (queue.filters.keyword || queue.filters.subject) return '没有匹配记录，请调整筛选条件'
  if (comments.value) return '暂时没有图文评论'
  return queue.filters.tab === 'closed' ? '暂无已归档举报' : '暂无待处理的作品或图文评论举报'
})

watch(() => route.query.tab, value => {
  if (route.name !== 'content-moderation') return
  Object.assign(queue.filters, { tab: tab(value), subject: '', keyword: '' })
  void queue.search()
}, { immediate: true })

function selectTab(value: unknown) {
  if (!busy.value) void router.replace({ name: 'content-moderation', query: { tab: tab(value) } })
}

const effects: Record<ModerationAction, string> = {
  hide: '该评论将对用户隐藏，举报仍需单独归档。',
  restore: '恢复后，评论区开放时用户可再次看到该评论。',
  close: '归档后，举报移至已归档列表，作品和评论的可见性保持不变。',
  'disable-comments': '此作品的全部评论将暂时不可见，用户也无法发表评论。已有评论会保留。',
  'enable-comments': '此作品将重新允许评论，未被隐藏的评论恢复可见。',
}

async function act(row: QueueEntry, action: ModerationAction) {
  if (busy.value || queue.loading.value || !moderationActions(row).includes(action)) return
  const label = ACTIONS[action]
  const subject = row.commentId && !action.endsWith('-comments') ? '评论「' + row.body + '」' : '作品「' + row.title + '」'
  busy.value = row.id
  try {
    const confirmed = await confirmAction({
      title: '确认' + label + '？', message: subject + '。' + effects[action], confirmText: label,
      danger: action === 'close' || action === 'hide' || action === 'disable-comments',
    })
    if (!confirmed) return
    try {
      await api.moderate(row, action)
      notifyRecorded(label)
    } catch (failure) {
      showError(failure)
    }
    // 每次都重读状态和版本，避免继续使用已失效的评论版本或作品开关版本。
    await queue.load()
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <PageSection title="评论与举报" description="处理发现页的作品举报和图文评论。视频评论举报请在“举报与反馈”中处理。">
    <template #actions>
      <el-button :icon="Refresh" :loading="queue.loading.value" :disabled="!!busy" @click="queue.load()">刷新</el-button>
    </template>

    <el-tabs :model-value="queue.filters.tab" @update:model-value="selectTab">
      <el-tab-pane :disabled="!!busy" name="pending" :label="'待处理举报 ' + (queue.loading.value ? '…' : pending ?? '…')" />
      <el-tab-pane :disabled="!!busy" name="comments" label="图文评论" />
      <el-tab-pane :disabled="!!busy" name="closed" label="已归档举报" />
    </el-tabs>
    <form class="toolbar" @submit.prevent="queue.search()">
      <el-input v-model="queue.filters.keyword" :prefix-icon="Search" maxlength="80" clearable aria-label="搜索社区记录"
                placeholder="搜索作品标题、评论或原因" data-testid="social-search" :disabled="!!busy" @clear="queue.search()" />
      <el-select v-model="queue.filters.subject" clearable :value-on-clear="''" :disabled="!!busy" aria-label="按对象筛选"
                 :placeholder="comments ? '全部评论' : '全部举报对象'" @change="queue.search()">
        <template v-if="comments">
          <el-option label="未隐藏" value="visible" />
          <el-option label="已隐藏" value="hidden" />
        </template>
        <template v-else>
          <el-option label="作品" value="work" />
          <el-option label="图文评论" value="comment" />
        </template>
      </el-select>
      <el-button type="primary" native-type="submit" :disabled="!!busy">查询</el-button>
    </form>
    <p v-if="queue.filters.tab === 'pending' && pending" class="note">请先核实举报。违规作品可到发布页下线，违规评论可在此隐藏，处理完再归档举报。</p>
    <PagedTable :items="queue.items.value" :total="queue.total.value" :page="queue.page.value" :size="queue.size.value"
                :loading="queue.loading.value" :error="queue.error.value" row-key="id" :empty-text="emptyText"
                @change-page="queue.changePage" @change-size="queue.changeSize" @retry="queue.load()">
      <el-table-column v-if="!narrow" label="时间" width="158">
        <template #default="{ row }">{{ formatDateTime(entry(row).createdAt) }}</template>
      </el-table-column>
      <el-table-column label="内容" :min-width="narrow ? 135 : 245">
        <template #default="{ row }">
          <strong>{{ entry(row).title }}</strong>
          <div class="meta">
            {{ row.kind === 'VIDEO' ? '视频' : '资讯' }} · {{ AUTHOR_TYPES[entry(row).authorKind] }}
            <template v-if="row.kind !== 'VIDEO' && !row.enabled"> · 评论已关闭</template>
            <el-button link type="primary" :disabled="!!busy" @click="router.push(workLocation(entry(row)))">
              {{ row.authorKind === 'USER' ? '查看投稿' : '查看作品' }}
            </el-button>
          </div>
          <div v-if="row.commentId" class="comment">{{ row.body }}</div>
          <template v-if="narrow">
            <div class="meta">{{ formatDateTime(entry(row).createdAt) }}</div>
            <div>{{ row.commentId ? row.hidden ? '本条已隐藏' : '本条未隐藏' : '作品' }}
              <template v-if="entry(row).reason"> · {{ REASONS[entry(row).reason!] }}</template>
            </div>
            <div class="inline-actions">
              <el-button v-for="action in moderationActions(entry(row))" :key="action" link type="primary"
                         :data-testid="'social-' + action + '-' + row.id" :disabled="!!busy || queue.loading.value"
                         @click="act(entry(row), action)">{{ ACTIONS[action] }}</el-button>
            </div>
          </template>
        </template>
      </el-table-column>
      <el-table-column v-if="!narrow && !comments" label="举报原因" min-width="105">
        <template #default="{ row }">{{ entry(row).reason ? REASONS[entry(row).reason!] : '—' }}</template>
      </el-table-column>
      <el-table-column v-if="!narrow" label="对象" width="114">
        <template #default="{ row }">
          <el-tag v-if="row.commentId" :type="row.hidden ? 'warning' : 'success'">{{ row.hidden ? '本条已隐藏' : '本条未隐藏' }}</el-tag>
          <el-tag v-else type="info">作品</el-tag>
        </template>
      </el-table-column>
      <el-table-column v-if="!narrow" label="操作" width="256" fixed="right">
        <template #default="{ row }">
          <el-button v-for="action in moderationActions(entry(row))" :key="action" link type="primary"
                     :data-testid="'social-' + action + '-' + row.id" :disabled="!!busy || queue.loading.value"
                     @click="act(entry(row), action)">{{ ACTIONS[action] }}</el-button>
          <span v-if="!moderationActions(entry(row)).length" class="meta">已归档</span>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>
</template>

<style scoped>
.toolbar { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
.toolbar .el-input { max-width: 290px; }
.toolbar .el-select { width: 146px; }
.note { margin: 0 0 16px; padding: 10px 14px; border-radius: 6px; color: var(--el-text-color-regular); background: var(--el-fill-color-light); }
.meta { margin-top: 4px; line-height: 1.7; font-size: 12px; color: var(--el-text-color-secondary); }
.meta .el-button { margin-left: 6px; font-size: inherit; }
.comment { margin-top: 6px; white-space: pre-wrap; color: var(--el-text-color-regular); }
.comment, strong { overflow-wrap: anywhere; }
.inline-actions { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.inline-actions .el-button { min-height: 36px; margin: 0; }
@media (max-width: 760px) { .toolbar .el-input { max-width: none; } }
</style>
