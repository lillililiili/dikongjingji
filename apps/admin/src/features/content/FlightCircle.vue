<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { http } from '@/core/http'
import { errorMessage, isApiError } from '@/core/http/api-error'
import { notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import { useNarrowScreen } from '@/core/ui/use-narrow-screen'
import { refreshPendingNotices } from '@/features/ops-notices/refresh'
import { circleActions } from './circle-actions'
import { createCircleApi, states, targets, type Category, type Command, type Detail,
  type Post, type Queue, type Report, type Tab, type User } from './circle-api'
import CircleReviewMedia from './CircleReviewMedia.vue'

const route = useRoute()
const narrow = useNarrowScreen(1150)
const api = createCircleApi(http)
const data = shallowRef<Queue>()
const detail = shallowRef<Detail>()
const loading = ref(false)
const saving = ref(false)
const failure = ref('')
const tab = ref<Tab>('posts')
const keyword = ref('')
const status = ref('')
const category = ref('')
const pageSize = 15
const open = ref(false)
const selection = ref('')
const detailError = ref('')
const mediaReady = ref(false)
const post = computed(() => detail.value?.post)
const posts = computed(() => (data.value?.items ?? []) as Post[])
const reports = computed(() => (data.value?.items ?? []) as Report[])
const users = computed(() => (data.value?.items ?? []) as User[])
const categories = computed(() => (data.value?.items ?? []) as Category[])
const statuses = computed(() => {
  if (tab.value === 'posts') return states
  if (tab.value === 'reports') return { OPEN: '待处理', CLOSED: '已处理' }
  return { BANNED: '已禁言', NORMAL: '正常' }
})
let queueTicket = 0
let detailTicket = 0
let searchTimer: ReturnType<typeof setTimeout> | undefined
let page = 1

async function read(requestedPage = page) {
  clearTimeout(searchTimer)
  const ticket = ++queueTicket
  loading.value = true
  failure.value = ''
  try {
    const result = await api.list({
      tab: tab.value, category: category.value, keyword: keyword.value, status: status.value,
    }, requestedPage, pageSize)
    if (ticket !== queueTicket) return
    const last = Math.max(1, Math.ceil(result.total / pageSize))
    if (requestedPage > last) {
      await read(last)
      return
    }
    page = requestedPage
    data.value = result
  } catch (error) {
    if (ticket === queueTicket) {
      failure.value = errorMessage(error)
      data.value = undefined
    }
  } finally {
    if (ticket === queueTicket) loading.value = false
  }
}

function reset(initial = '') {
  status.value = initial
  category.value = ''
  keyword.value = ''
  page = 1
  data.value = undefined
  void read()
}

function search() {
  clearTimeout(searchTimer)
  ++queueTicket
  loading.value = true
  searchTimer = setTimeout(() => void read(1), 280)
}

watch(() => route.fullPath, () => {
  const value = route.query.tab
  tab.value = value === 'reports' || value === 'users' || value === 'categories' ? value : 'posts'
  const filter = route.query.status
  reset(typeof filter === 'string' && tab.value !== 'categories' && Object.hasOwn(statuses.value, filter) ? filter : '')
}, { immediate: true })

onBeforeUnmount(() => {
  ++queueTicket
  ++detailTicket
  clearTimeout(searchTimer)
})

async function show(id: string, commentPage = 1) {
  const ticket = ++detailTicket
  selection.value = id
  open.value = true
  detailError.value = ''
  detail.value = undefined
  mediaReady.value = false
  try {
    const result = await api.detail(id, commentPage, pageSize)
    if (ticket === detailTicket && open.value) {
      detail.value = result
      mediaReady.value = !result.post.images.length && !result.post.video
    }
  } catch (error) {
    if (ticket === detailTicket) detailError.value = errorMessage(error)
  }
}

async function execute(command: Command, label: string) {
  if (saving.value) return
  saving.value = true
  try {
    const result = await api.moderate(command)
    if (!result.ok) throw new Error('未能完成操作，请刷新后重试')
    notifyRecorded(label)
    refreshPendingNotices()
    if (open.value && command.action !== 'HIDE_COMMENT') open.value = false
    await Promise.all([read(), open.value && show(selection.value, detail.value?.page)])
  } catch (error) {
    showError(error)
    if (isApiError(error, 'OPS_VERSION_CONFLICT')) {
      await Promise.all([read(), open.value && show(selection.value, detail.value?.page)])
    }
  } finally {
    saving.value = false
  }
}

const { moderate, restrict, hide, resolve, change } = circleActions(execute)
function reportComment(report: Report) {
  if (report.commentId && report.commentVersion != null && report.commentHidden != null) {
    return hide(report.commentId, report.commentVersion, report.commentHidden, report.excerpt)
  }
}
</script>

<template>
  <PageSection title="飞行圈管理" description="处理供需与交流帖子、评论和举报。单独投稿的视频和资讯请分别到「内容审核」「资讯投稿」处理。">
    <template #actions><el-button :icon="Refresh" :loading="loading" @click="read()">刷新</el-button></template>
    <el-alert v-if="failure" type="error" :title="failure" :closable="false" />
    <el-tabs v-model="tab" @tab-change="reset()">
      <el-tab-pane name="posts" :label="'帖子审核' + (data?.pending ? '（' + data.pending + ' 待审）' : '')" />
      <el-tab-pane name="reports" :label="'举报处理' + (data?.reported ? '（' + data.reported + ' 待处理）' : '')" />
      <el-tab-pane name="users" label="用户管理" />
      <el-tab-pane name="categories" label="分类管理" />
    </el-tabs>
    <div v-if="tab !== 'categories'" class="filters">
      <el-input v-model="keyword" maxlength="80" clearable aria-label="关键词"
                :placeholder="tab === 'posts' ? '搜标题、正文、城市或作者' : tab === 'reports' ? '搜用户、举报内容或原因' : '搜昵称、简介或城市'"
                @input="search" @keyup.enter="read(1)" />
      <el-select v-if="tab === 'posts'" v-model="category" aria-label="分类" placeholder="全部分类"
                 clearable :value-on-clear="''" @change="read(1)">
        <el-option v-for="c in data?.categories" :key="c.code" :value="c.code" :label="c.label" />
      </el-select>
      <el-select v-model="status" aria-label="状态" placeholder="全部状态" clearable :value-on-clear="''" @change="read(1)">
        <el-option v-for="(name, code) in statuses" :key="code" :value="code" :label="name" />
      </el-select>
      <el-button @click="reset()">重置</el-button>
    </div>

    <div v-loading="loading || saving" class="table-area">
      <el-table v-if="tab === 'posts'" row-key="id" :data="posts" empty-text="暂无匹配帖子">
        <el-table-column label="帖子" min-width="225">
          <template #default="{ row }">
            <el-button link type="primary" class="headline" @click="show(row.id)">{{ row.title }}</el-button>
            <div class="muted">{{ row.author }}　{{ row.cityName }}　{{ row.comments }} 条评论</div>
            <div v-if="narrow" class="muted">{{ row.categoryName }}　{{ formatDateTime(row.createdAt) }}</div>
          </template>
        </el-table-column>
        <el-table-column v-if="!narrow" prop="categoryName" label="分类" min-width="105" />
        <el-table-column label="状态" width="105">
          <template #default="{ row }">
            <el-tag :type="row.status === 'PENDING' ? 'warning' : row.status === 'PUBLISHED' ? 'success' : 'info'">
              {{ states[(row as Post).status] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="!narrow" label="提交时间" width="172">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" :fixed="narrow ? false : 'right'" :width="narrow ? 168 : 265">
          <template #default="{ row }">
            <div class="actions">
              <el-button link type="primary" @click="show(row.id)">{{ row.status === 'PENDING' ? '审核帖子' : '查看' }}</el-button>
              <template v-if="row.status === 'PUBLISHED'">
                <el-button link type="primary" @click="moderate(row as Post, 'PIN')">{{ row.pinned ? '取消置顶' : '置顶' }}</el-button>
                <el-button link type="primary" @click="moderate(row as Post, 'RECOMMEND')">{{ row.recommended ? '取消推荐' : '推荐' }}</el-button>
                <el-button link type="danger" @click="moderate(row as Post, 'HIDE')">下架</el-button>
              </template>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <el-table v-else-if="tab === 'reports'" row-key="id" :data="reports" empty-text="暂无举报">
        <el-table-column label="举报内容" min-width="215">
          <template #default="{ row }">
            <b>{{ targets[(row as Report).type] }} · {{ row.reason }}</b><p>{{ row.excerpt }}</p>
            <CircleReviewMedia v-if="row.type === 'MESSAGE' && row.image" evidence :images="[row.image]" video="" />
            <div v-if="row.type === 'MESSAGE' && row.status === 'CLOSED'" class="muted">举报已处理，私信证据不再展示</div>
            <div class="muted">{{ row.reporter }} 举报于 {{ formatDateTime(row.createdAt) }}</div>
            <div v-if="narrow">被举报人　{{ row.target.name }} {{ row.target.banned ? '（已禁言）' : '' }}</div>
          </template>
        </el-table-column>
        <el-table-column v-if="!narrow" label="被举报人" min-width="138">
          <template #default="{ row }">{{ row.target.name }} {{ row.target.banned ? '（已禁言）' : '' }}</template>
        </el-table-column>
        <el-table-column label="处理进度" min-width="116">
          <template #default="{ row }">{{ row.status === 'OPEN' ? '待处理' : '已处理' }}<p>{{ row.resolution }}</p></template>
        </el-table-column>
        <el-table-column label="操作" :width="narrow ? 152 : 245">
          <template #default="{ row }">
            <div class="actions">
              <el-button v-if="row.postId" link type="primary" @click="show(row.postId)">查看帖子</el-button>
              <template v-if="row.status === 'OPEN'">
                <el-button v-if="row.commentId" link type="primary" @click="reportComment(row as Report)">
                  {{ row.commentHidden ? '恢复评论' : '隐藏评论' }}
                </el-button>
                <el-button link type="danger" @click="restrict(row.target)">{{ row.target.banned ? '解除禁言' : '禁言' }}</el-button>
                <el-button link type="primary" @click="resolve(row as Report)">完成处理</el-button>
              </template>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <el-table v-else-if="tab === 'users'" row-key="userId" :data="users" empty-text="暂无匹配用户">
        <el-table-column label="用户" min-width="155">
          <template #default="{ row }">
            {{ row.name }} <el-tag v-if="row.verified" type="success" size="small">认证飞手</el-tag>
            <div class="muted">{{ row.cityName }}</div>
            <p v-if="narrow">{{ row.bio }}</p>
          </template>
        </el-table-column>
        <el-table-column v-if="!narrow" prop="bio" label="简介" min-width="190" show-overflow-tooltip />
        <el-table-column label="状态及原因" min-width="156">
          <template #default="{ row }">{{ row.banned ? '已禁言' : '正常' }}<p>{{ row.banReason }}</p></template>
        </el-table-column>
        <el-table-column label="操作" width="120">
          <template #default="{ row }">
            <el-button link :type="row.banned ? 'primary' : 'danger'" @click="restrict(row as User)">
              {{ row.banned ? '解除禁言' : '禁言' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-table v-else row-key="code" :data="categories" empty-text="暂无分类">
        <el-table-column prop="label" label="名称" min-width="105" />
        <el-table-column prop="posts" label="帖子数" min-width="82" />
        <el-table-column label="状态" min-width="90"><template #default="{ row }">{{ row.enabled ? '已启用' : '已停用' }}</template></el-table-column>
        <el-table-column label="操作" min-width="155">
          <template #default="{ row }">
            <el-button link type="primary" @click="change(row as Category, true)">修改名称</el-button>
            <el-button link :type="row.enabled ? 'warning' : 'primary'" @click="change(row as Category)">{{ row.enabled ? '停用' : '启用' }}</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
    <el-pagination v-if="data && data.total > pageSize" :current-page="data.page" :total="data.total"
                   :page-size="pageSize" layout="total, prev, pager, next" :pager-count="5" @current-change="read" />
    <el-drawer v-model="open" title="帖子详情" size="min(615px,95vw)" destroy-on-close>
      <el-alert v-if="detailError" type="error" :closable="false">
        {{ detailError }} <el-button type="primary" link @click="show(selection)">重试</el-button>
      </el-alert>
      <template v-else-if="detail && post">
        <el-tag>{{ states[post.status] }}</el-tag>　{{ post.categoryName }}　{{ post.cityName }}
        <h2>{{ post.title }}</h2>
        <div class="muted">{{ post.author }}　{{ formatDateTime(post.createdAt) }} 提交</div>
        <p>{{ post.body }}</p>
        <p v-if="post.workTime">作业时间　{{ post.workTime }}</p>
        <p v-if="post.budget">预算　{{ post.budget }}</p>
        <p v-if="post.expiresAt" class="muted">有效期至 {{ formatDateTime(post.expiresAt) }}</p>
        <CircleReviewMedia :images="post.images" :video="post.video" @ready="mediaReady = $event" />
        <el-alert v-if="post.reason" type="warning" :closable="false" :title="post.reason" />
        <el-divider />
        <b>评论（{{ detail.total }}）</b>
        <div v-for="c in detail.items" :key="c.id" class="comment">
          <div class="muted">{{ c.author }}　{{ formatDateTime(c.createdAt) }}　{{ c.hidden ? '已隐藏' : '' }}</div>
          <p>{{ c.body }}</p>
          <el-button type="primary" link :disabled="saving" @click="hide(c.id, c.version, c.hidden, c.body)">{{ c.hidden ? '恢复评论' : '隐藏评论' }}</el-button>
        </div>
        <el-pagination v-if="detail.total > pageSize" :current-page="detail.page" :page-size="pageSize"
                       :total="detail.total" layout="prev, pager, next" :pager-count="5" @current-change="show(selection, $event)" />
        <template v-if="detail.history.length">
          <el-divider />
          <b>审核记录</b>
          <p v-for="record in detail.history" :key="record.version" class="muted">{{ formatDateTime(record.createdAt) }}　{{ record.actorName }}　{{ record.action === 'HIDE' ? '下架 · ' : record.action === 'REJECT' ? '驳回 · ' : '' }}{{ record.reason }}</p>
        </template>
      </template>
      <el-skeleton v-else animated />
      <template #footer>
        <el-button @click="open = false">关闭</el-button>
        <template v-if="post">
          <el-button v-if="post.status === 'PENDING'" type="danger" plain :disabled="saving" @click="moderate(post, 'REJECT')">驳回</el-button>
          <el-button v-if="['PENDING','HIDDEN'].includes(post.status)" type="primary" :loading="saving"
                     :disabled="!mediaReady" @click="moderate(post, 'APPROVE')">{{ post.status === 'PENDING' ? '审核通过并发布' : '重新上架' }}</el-button>
          <el-button v-if="post.status === 'PUBLISHED'" type="danger" :disabled="saving" @click="moderate(post, 'HIDE')">下架</el-button>
        </template>
      </template>
    </el-drawer>
  </PageSection>
</template>

<style scoped>
.filters, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.filters { margin-bottom: 18px; }
.filters .el-input { width: min(260px, 100%); }
.filters .el-select { width: 150px; }
.table-area { min-height: 85px; }
.actions .el-button { margin-left: 0; }
.muted { font-size: 13px; color: var(--el-text-color-secondary); overflow-wrap: anywhere; }
h2 { font-size: 19px; overflow-wrap: anywhere; }
p, .comment { white-space: pre-wrap; line-height: 1.7; overflow-wrap: anywhere; margin: 8px 0; }
.comment { padding: 10px 0; border-bottom: 1px solid var(--el-border-color-light); }
.headline { white-space: normal; height: auto; text-align: left; line-height: 1.65; overflow-wrap: anywhere; }
.headline :deep(span) { display: block; }
.el-pagination { justify-content: flex-end; margin-top: 16px; flex-wrap: wrap; }
</style>
