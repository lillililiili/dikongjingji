<script setup lang="ts">
/** 知识和视频各自筛选、分页，标题和操作列共用编辑入口。 */
import { ElMessage } from 'element-plus'
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { PUBLISH_STATUS_OPTIONS, publishStatusLabel, publishStatusTag } from '@/core/ops/ops-common'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { usePagedList } from '@/core/ui/use-paged-list'

import CityPicker from './components/CityPicker.vue'
import ContentActionsColumn from './components/ContentActionsColumn.vue'
import {
  createContentOpsApi,
  type ContentFilters,
  type OpsContentSummary,
} from './content-api'

type Tab = 'articles' | 'videos'

const route = useRoute()
const router = useRouter()
const api = createContentOpsApi(http)
const { cityName } = useCityNames()
const initialTab = (['articles', 'videos'] as const).find((tab) => tab === route.query.tab) ?? 'articles'
const tab = ref<Tab>(initialTab)

const articles = usePagedList<OpsContentSummary, ContentFilters>((filters, page, size) => api.articles(filters, page, size),
  { keyword: '', cityCode: '', status: '' })
const videos = usePagedList<OpsContentSummary, ContentFilters>((filters, page, size) => api.videos(filters, page, size),
  { keyword: '', cityCode: '', status: '' })
const loaded = new Set<Tab>()

function show(next: Tab): void {
  void router.replace({ query: { ...route.query, tab: next } })
  if (loaded.has(next)) return
  loaded.add(next)
  if (next === 'articles') void articles.load()
  else void videos.load()
}

watch(tab, show)

function create(): void {
  const name = tab.value === 'articles' ? 'content-article-new' : 'content-video-new'
  void router.push({ name })
}

function openContent(row: OpsContentSummary): void {
  void router.push(row.kind === 'VIDEO'
    ? { name: 'content-video', params: { videoId: row.contentId } }
    : { name: 'content-article', params: { articleId: row.contentId } })
}

const removing = ref(false)

async function removeContent(row: OpsContentSummary): Promise<void> {
  const published = row.status === 'PUBLISHED'
  if (removing.value || (!published && !row.deletable)) return
  removing.value = true
  const isDraft = row.status === 'DRAFT'
  const video = row.kind === 'VIDEO'
  const list = video ? videos : articles
  try {
    const confirmed = await confirmAction({
      title: published ? '确认下线并删除' : isDraft ? '确认删除草稿' : '确认删除',
      message: published
        ? `“${row.title}”将立即下线并删除，客户将无法在 App 中查看，删除后无法恢复。`
        : `删除“${row.title}”后无法恢复。`,
      confirmText: published ? '下线并删除' : '删除',
      danger: true,
    })
    if (!confirmed) return
    let version = row.version
    let takenOffline = false
    try {
      if (published) {
        const offline = video ? api.offlineVideo : api.offlineArticle
        const result = await offline(row.contentId, version)
        if (result.status !== 'OFFLINE') throw new Error('未确认内容下线，已停止删除，请核对最新状态。')
        // 只删除本次下线返回的版本，防止覆盖另一位运营的修改。
        version = result.version
        takenOffline = true
      }
      await api.deleteContent(video ? 'videos' : 'articles', row.contentId, version)
      ElMessage.success(published ? '已下线并删除' : isDraft ? '草稿已删除' : '已删除')
    } catch (failure) {
      showError(takenOffline
        ? new Error(`内容已下线，删除结果未确认。${errorMessage(failure)}。请核对刷新后的列表。`)
        : failure)
    }
    await list.load()
  } finally {
    removing.value = false
  }
}

onMounted(() => show(tab.value))
</script>

<template>
  <PageSection
    title="知识与视频"
    description="管理 App 发现页的知识和视频。"
  >
    <template #actions>
      <el-button @click="router.push('/content/agreements')">平台协议</el-button>
      <el-button type="primary" data-testid="content-create" @click="create">
        新建{{ tab === 'articles' ? '知识' : '视频' }}
      </el-button>
    </template>

    <el-tabs v-model="tab">
      <el-tab-pane label="知识" name="articles">
        <el-form class="filters" inline @submit.prevent="articles.search()">
          <el-form-item label="关键词">
            <el-input v-model="articles.filters.keyword" clearable maxlength="20" placeholder="标题或作者" @clear="articles.search()" />
          </el-form-item>
          <el-form-item label="城市">
            <CityPicker v-model="articles.filters.cityCode" placeholder="全部城市" @update:model-value="articles.search()" />
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="articles.filters.status" clearable placeholder="全部" style="width: 110px" @change="articles.search()">
              <el-option v-for="option in PUBLISH_STATUS_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" native-type="submit">查询</el-button>
            <el-button @click="articles.reset()">重置</el-button>
          </el-form-item>
        </el-form>
        <PagedTable
          :items="articles.items.value"
          :total="articles.total.value"
          :page="articles.page.value"
          :size="articles.size.value"
          :loading="articles.loading.value"
          :error="articles.error.value"
          row-key="contentId"
          origin-resource="CONTENT"
          empty-text="没有符合条件的知识"
          @change-page="articles.changePage"
          @change-size="articles.changeSize"
          @retry="articles.load()"
        >
          <el-table-column label="标题" min-width="172">
            <template #default="{ row }">
              <el-button link type="primary" @click="openContent(row as OpsContentSummary)">{{ (row as OpsContentSummary).title }}</el-button>
              <el-tag v-if="(row as OpsContentSummary).sponsored" size="small" type="info">广告</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="authorName" label="作者" min-width="104" show-overflow-tooltip />
          <el-table-column label="城市" width="84" show-overflow-tooltip>
            <template #default="{ row }">{{ cityName((row as OpsContentSummary).cityCode, '全国') }}</template>
          </el-table-column>
          <el-table-column label="状态" width="88">
            <template #default="{ row }">
              <el-tag :type="publishStatusTag((row as OpsContentSummary).status)">{{ publishStatusLabel((row as OpsContentSummary).status) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="发布时间" width="140">
            <template #default="{ row }">{{ formatDateTime((row as OpsContentSummary).publishedAt) }}</template>
          </el-table-column>
          <el-table-column label="最后修改" width="140">
            <template #default="{ row }">{{ formatDateTime((row as OpsContentSummary).updatedAt) }}</template>
          </el-table-column>
          <ContentActionsColumn :busy="removing" @edit="openContent" @remove="removeContent" />
        </PagedTable>
      </el-tab-pane>

      <el-tab-pane label="视频" name="videos">
        <el-form class="filters" inline @submit.prevent="videos.search()">
          <el-form-item label="关键词">
            <el-input v-model="videos.filters.keyword" clearable maxlength="20" placeholder="标题或作者" @clear="videos.search()" />
          </el-form-item>
          <el-form-item label="城市">
            <CityPicker v-model="videos.filters.cityCode" placeholder="全部城市" @update:model-value="videos.search()" />
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="videos.filters.status" clearable placeholder="全部" style="width: 110px" @change="videos.search()">
              <el-option v-for="option in PUBLISH_STATUS_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" native-type="submit">查询</el-button>
            <el-button @click="videos.reset()">重置</el-button>
          </el-form-item>
        </el-form>
        <PagedTable
          :items="videos.items.value"
          :total="videos.total.value"
          :page="videos.page.value"
          :size="videos.size.value"
          :loading="videos.loading.value"
          :error="videos.error.value"
          row-key="contentId"
          origin-resource="CONTENT"
          empty-text="没有符合条件的视频"
          @change-page="videos.changePage"
          @change-size="videos.changeSize"
          @retry="videos.load()"
        >
          <el-table-column label="标题" min-width="172">
            <template #default="{ row }">
              <el-button link type="primary" @click="openContent(row as OpsContentSummary)">{{ (row as OpsContentSummary).title }}</el-button>
              <el-tag v-if="(row as OpsContentSummary).sponsored" size="small" type="info">广告</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="authorName" label="作者" min-width="104" show-overflow-tooltip />
          <el-table-column label="城市" width="84" show-overflow-tooltip>
            <template #default="{ row }">{{ cityName((row as OpsContentSummary).cityCode, '全国') }}</template>
          </el-table-column>
          <el-table-column label="状态" width="88">
            <template #default="{ row }">
              <el-tag :type="publishStatusTag((row as OpsContentSummary).status)">{{ publishStatusLabel((row as OpsContentSummary).status) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="发布时间" width="140">
            <template #default="{ row }">{{ formatDateTime((row as OpsContentSummary).publishedAt) }}</template>
          </el-table-column>
          <el-table-column label="最后修改" width="140">
            <template #default="{ row }">{{ formatDateTime((row as OpsContentSummary).updatedAt) }}</template>
          </el-table-column>
          <ContentActionsColumn :busy="removing" @edit="openContent" @remove="removeContent" />
        </PagedTable>
      </el-tab-pane>
    </el-tabs>
  </PageSection>
</template>

<style scoped>
:is(#pane-articles, #pane-videos) .paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link) {
  min-width: 0;
  max-width: 100%;
}

:is(#pane-articles, #pane-videos) .paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link > span) {
  display: block;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

:deep(:is(#pane-articles, #pane-videos) .el-table__body td:first-child > .cell:has(> .el-tag)) {
  display: flex;
  align-items: center;
}

:deep(:is(#pane-articles, #pane-videos) .el-table__body td:first-child > .cell > .el-tag) {
  flex-shrink: 0;
}

.filters {
  margin-bottom: 4px;
}
</style>
