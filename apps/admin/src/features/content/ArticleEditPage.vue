<script setup lang="ts">
/**
 * 资讯的新建和编辑：标题、作者、城市、封面、示例标记、正文块（含正文配图）、内容中提到；
 * 上线（立即或定时）、下线。新建保存后跳到详情地址继续编辑。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { NEWS_CATEGORIES } from '../../../../shared/news'
import { http } from '@/core/http'
import MediaField from '@/core/ops/MediaField.vue'
import { publishStatusLabel, publishStatusTag } from '@/core/ops/ops-common'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'

import AuthorField from './components/AuthorField.vue'
import BlockEditor from './components/BlockEditor.vue'
import CityPicker from './components/CityPicker.vue'
import PublishDialog from './components/PublishDialog.vue'
import RefsEditor from './components/RefsEditor.vue'
import { createContentOpsApi, type OpsArticle } from './content-api'
import {
  LIMITS,
  MISSING_LABELS,
  articleForm,
  articleProblems,
  articleRequest,
  beijingToIso,
  type ArticleForm,
} from './content-rules'
import { useContentEditor } from './use-content-editor'

const route = useRoute()
const router = useRouter()
const api = createContentOpsApi(http)
const form = reactive<ArticleForm>(articleForm())
const editor = useContentEditor<OpsArticle>(api.article, form)
const publishing = ref(false)

function selectCategory(code: string | number | boolean | undefined) {
  form.news.category = NEWS_CATEGORIES.find(section => section.code === code)?.code ?? null
}
// 运营表单统一按北京时间输入。接口仍使用带时区的时间，回填不修改未编辑的秒数。
const expiresAt = computed({
  get() {
    const value = form.news.expiresAt
    return value ? new Date(Date.parse(value) + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') : ''
  },
  set(value: string | null) { form.news.expiresAt = value ? beijingToIso(value) : null },
})
const expired = computed(() => Boolean(article.value?.news?.expiresAt
  && Date.parse(article.value.news.expiresAt) <= Date.now()))


const articleId = computed(() => (route.params.articleId ? String(route.params.articleId) : null))
const article = computed(() => editor.entity.value)
const problems = computed(() => articleProblems(form, editor.entity.value))

watch(article, (current) => {
  if (!current) return
  Object.assign(form, articleForm(current))
  editor.markSaved()
})

async function save(): Promise<void> {
  if (editor.busy.value || (articleId.value && !article.value)) return
  if (problems.value.length) {
    showError(new Error(problems.value[0]))
    return
  }
  if (!form.title.trim()) {
    showError(new Error('请填写标题'))
    return
  }
  const current = article.value
  const live = current?.status === 'PUBLISHED'
  const confirmed = await confirmAction({
    title: current ? '确认保存修改' : '确认新建草稿',
    message: current
      ? (live ? '这篇资讯已上线，保存后 App 上马上显示新内容；封面、正文等必填项要保持齐全。' : '保存修改，草稿在 App 上看不到。')
      : '新建一篇草稿，上线前 App 上看不到。',
    confirmText: '保存',
    danger: live,
  })
  if (!confirmed) return
  const saved = await editor.run(
    () => (current
      ? api.updateArticle(current.articleId, articleRequest(form, current.version))
      : api.createArticle(articleRequest(form, null))),
    current ? '保存修改' : '新建草稿',
  )
  if (saved && !current) await router.replace({ name: 'content-article', params: { articleId: saved.articleId } })
}

async function publish(publishAt: string | null): Promise<void> {
  const current = article.value
  if (!current || editor.dirty.value) return
  if (current.news?.expiresAt && Date.parse(current.news.expiresAt) <= (publishAt ? Date.parse(publishAt) : Date.now())) {
    showError(new Error('请先把资讯的展示截止时间改到发布时间之后'))
    return
  }
  const done = await editor.run(() => api.publishArticle(current.articleId, current.version, publishAt), '上线')
  if (done) publishing.value = false
}

async function offline(): Promise<void> {
  const current = article.value
  if (!current || editor.dirty.value) return
  const confirmed = await confirmAction({
    title: '确认下线',
    message: `下线后 App 发现页和相关内容里都不再显示《${current.title}》，发布时间保留，可以再上线。`,
    confirmText: '下线',
    danger: true,
  })
  if (!confirmed) return
  await editor.run(() => api.offlineArticle(current.articleId, current.version), '下线')
}

onMounted(() => {
  if (articleId.value) void editor.load(articleId.value)
})
</script>

<template>
  <PageSection
    :title="article?.title ?? (articleId ? '资讯详情' : '新建资讯')"
    :description="article ? `${article.author.name}${article.sponsored ? ' · 广告' : ''}` : '可由平台、服务商或商家发布。不选城市时在全国展示。'"
    traced
  >
    <template #actions>
      <el-button @click="router.push({ name: 'content', query: { tab: 'articles' } })">返回列表</el-button>
      <template v-if="article">
        <el-button v-if="article.status !== 'PUBLISHED'" type="success" :disabled="editor.busy.value || editor.dirty.value" @click="publishing = true">上线</el-button>
        <el-button v-else type="danger" plain :disabled="editor.busy.value || editor.dirty.value" @click="offline">下线</el-button>
      </template>
      <el-button v-if="!articleId || article" type="primary" :loading="editor.busy.value" data-testid="article-save" @click="save">保存</el-button>
    </template>

    <el-alert v-if="editor.error.value" type="error" :title="editor.error.value" :closable="false" show-icon>
      <el-button v-if="articleId" size="small" @click="editor.load(articleId)">重新加载</el-button>
    </el-alert>
    <div v-else v-loading="editor.loading.value || editor.busy.value" class="article-edit">
      <el-alert v-if="editor.dirty.value" title="内容有未保存的修改，请先保存再调整上线状态。" type="info" :closable="false" />
      <div v-if="article" class="article-edit__status">
        <el-tag :type="publishStatusTag(article.status)">{{ publishStatusLabel(article.status) }}</el-tag>
        <span>发布时间 {{ formatDateTime(article.publishedAt) }}</span>
        <el-tag v-if="expired" type="warning">已到期，先下线再修改</el-tag>
        <span>版本 {{ article.version }} · 最后修改 {{ formatDateTime(article.updatedAt) }}</span>
        <span v-if="article.publishMissing.length" class="article-edit__missing">
          上线还差：{{ article.publishMissing.map((key) => MISSING_LABELS[key] ?? key).join('、') }}
        </span>
      </div>

      <el-form :disabled="editor.loading.value || editor.busy.value" label-width="96px" @submit.prevent>
        <el-form-item label="标题" required>
          <el-input v-model="form.title" :maxlength="LIMITS.title" show-word-limit placeholder="比如“无人机巡检如何识别光伏热斑”" />
        </el-form-item>
        <el-form-item label="资讯分类">
          <el-radio-group :model-value="form.news.category ?? ''" data-testid="news-category" @change="selectCategory">
            <el-radio-button v-for="item in NEWS_CATEGORIES" :key="item.code" :value="item.code">{{ item.label }}</el-radio-button>
          </el-radio-group>
          <span v-if="!form.news.category" class="article-edit__hint">未分类的旧稿可从「全部」查看</span>
        </el-form-item>
        <el-form-item label="稿件来源">
          <el-input :model-value="form.news.source ?? ''" @update:model-value="form.news.source = $event" data-testid="news-source" :maxlength="60" show-word-limit placeholder="选填，展示在资讯详情中" />
        </el-form-item>
        <el-form-item label="作者" required>
          <AuthorField v-model="form.author" />
        </el-form-item>
        <el-form-item label="城市">
          <CityPicker v-model="form.cityCode" placeholder="不选为全国" />
        </el-form-item>
        <el-form-item label="行业聚焦">
          <el-switch v-model="form.news.headline" data-testid="news-headline" :disabled="form.author.kind === 'MERCHANT' && !form.news.headline" aria-label="推荐为行业聚焦头条" />
          <span class="article-edit__hint">{{ form.author.kind === 'MERCHANT' ? '商家推广内容不进头条' : '推荐为首页头条。同城优先于全国，同一范围取最新发布的一篇。' }}</span>
        </el-form-item>
        <el-form-item label="展示截止">
          <el-date-picker v-model="expiresAt" type="datetime" format="YYYY-MM-DD HH:mm" value-format="YYYY-MM-DD HH:mm" placeholder="北京时间，留空长期展示" />
          <span class="article-edit__hint">到期后退出首页、发现与关联内容</span>
        </el-form-item>
        <el-form-item label="封面">
          <MediaField v-model="form.coverUrl" kind="IMAGE" />
        </el-form-item>
        <el-form-item label="示例数据">
          <el-switch v-model="form.sample" />
          <span class="article-edit__hint">示例内容在 App 上标“示例”。</span>
        </el-form-item>
        <el-form-item label="正文" required>
          <BlockEditor :blocks="form.blocks" />
        </el-form-item>
        <el-form-item label="内容中提到">
          <RefsEditor :refs="form.refs" :city-code="form.cityCode" />
        </el-form-item>
      </el-form>
    </div>
  </PageSection>

  <PublishDialog
    :open="publishing"
    :title="article?.title ?? ''"
    :busy="editor.busy.value"
    @close="publishing = false"
    @confirm="publish"
  />
</template>

<style scoped>
.article-edit {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.article-edit__status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  font-size: 13px;
  color: var(--admin-text-secondary);
}

.article-edit__missing {
  color: var(--el-color-warning-dark-2);
}

.article-edit__hint {
  margin-left: 8px;
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
