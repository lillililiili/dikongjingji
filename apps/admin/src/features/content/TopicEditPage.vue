<script setup lang="ts">
/** 专题的新建、编辑与上下线。按名称选择关联内容，按所选顺序保存。 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import MediaField from '@/core/ops/MediaField.vue'
import { publishStatusLabel, publishStatusTag } from '@/core/ops/ops-common'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'

import AuthorField from './components/AuthorField.vue'
import CityPicker from './components/CityPicker.vue'
import TopicItemsField from './components/TopicItemsField.vue'
import { createContentOpsApi, type OpsTopic } from './content-api'
import {
  LIMITS,
  MISSING_LABELS,
  topicForm,
  topicProblems,
  topicRequest,
  type TopicForm,
} from './content-rules'
import { useContentEditor } from './use-content-editor'

const route = useRoute()
const router = useRouter()
const api = createContentOpsApi(http)
const form = reactive<TopicForm>(topicForm())
const editor = useContentEditor<OpsTopic>(api.topic, form)
const dates = ref<[string, string] | null>(null)

const topicId = computed(() => (route.params.topicId ? String(route.params.topicId) : null))
const topic = computed(() => editor.entity.value)
const problems = computed(() => topicProblems(form, editor.entity.value))
const disabled = computed(() => editor.loading.value || editor.busy.value)

watch(topic, (current) => {
  if (!current) return
  Object.assign(form, topicForm(current))
  editor.markSaved()
  dates.value = current.startsOn && current.endsOn ? [current.startsOn, current.endsOn] : null
})

watch(dates, (range) => {
  form.startsOn = range?.[0] ?? ''
  form.endsOn = range?.[1] ?? ''
})

async function save(): Promise<void> {
  if (editor.busy.value || (topicId.value && !topic.value)) return
  if (!form.title.trim()) {
    showError(new Error('请填写标题'))
    return
  }
  if (problems.value.length) {
    showError(new Error(problems.value[0]))
    return
  }
  const current = topic.value
  const live = current?.status === 'PUBLISHED'
  const confirmed = await confirmAction({
    title: current ? '确认保存修改' : '确认新建草稿',
    message: current
      ? (live ? '这个专题已上线，保存后 App 专题页马上显示新内容。' : '保存修改，草稿在 App 上看不到。')
      : '新建一个专题草稿，上线前 App 上看不到。',
    confirmText: '保存',
    danger: live,
  })
  if (!confirmed) return
  const saved = await editor.run(
    () => (current
      ? api.updateTopic(current.topicId, topicRequest(form, current.version))
      : api.createTopic(topicRequest(form, null))),
    current ? '保存修改' : '新建草稿',
  )
  if (saved && !current) await router.replace({ name: 'content-topic', params: { topicId: saved.topicId } })
}

async function publish(): Promise<void> {
  const current = topic.value
  if (!current || editor.dirty.value) return
  const confirmed = await confirmAction({
    title: '确认上线',
    message: `上线后 ${current.startsOn} 至 ${current.endsOn} 在本城发现页推荐频道显示“${current.title}”，过期的分享链接仍能打开。`,
    confirmText: '上线',
  })
  if (!confirmed) return
  await editor.run(() => api.publishTopic(current.topicId, current.version), '上线')
}

async function offline(): Promise<void> {
  const current = topic.value
  if (!current || editor.dirty.value) return
  const confirmed = await confirmAction({
    title: '确认下线',
    message: `下线后 App 推荐频道不再显示“${current.title}”，打开专题链接会提示专题已下线。`,
    confirmText: '下线',
    danger: true,
  })
  if (!confirmed) return
  await editor.run(() => api.offlineTopic(current.topicId, current.version), '下线')
}

onMounted(() => {
  if (topicId.value) void editor.load(topicId.value)
})
</script>

<template>
  <PageSection
    :title="topic?.title ?? (topicId ? '专题详情' : '新建专题')"
    :description="topic ? `${topic.publisher.name} · ${topic.startsOn}–${topic.endsOn}` : '一个城市一段时间的合集，挂活动、场馆、图文和商家内容。'"
    traced
  >
    <template #actions>
      <el-button @click="router.push({ name: 'content', query: { tab: 'topics' } })">返回列表</el-button>
      <template v-if="topic">
        <el-button v-if="topic.status !== 'PUBLISHED'" type="success" :disabled="editor.busy.value || editor.dirty.value" @click="publish">上线</el-button>
        <el-button v-else type="danger" plain :disabled="editor.busy.value || editor.dirty.value" @click="offline">下线</el-button>
      </template>
      <el-button v-if="!topicId || topic" type="primary" :loading="editor.busy.value" @click="save">保存</el-button>
    </template>

    <el-alert v-if="editor.error.value" type="error" :title="editor.error.value" :closable="false" show-icon>
      <el-button v-if="topicId" size="small" @click="editor.load(topicId)">重新加载</el-button>
    </el-alert>
    <div v-else v-loading="editor.loading.value || editor.busy.value" class="topic-edit">
      <el-alert v-if="editor.dirty.value" title="内容有未保存的修改，请先保存再调整上线状态。" type="info" :closable="false" />
      <div v-if="topic" class="topic-edit__status">
        <el-tag :type="publishStatusTag(topic.status)">{{ publishStatusLabel(topic.status) }}</el-tag>
        <span>版本 {{ topic.version }} · 最后修改 {{ formatDateTime(topic.updatedAt) }}</span>
        <span v-if="topic.publishMissing.length" class="topic-edit__missing">
          上线还差：{{ topic.publishMissing.map((key) => MISSING_LABELS[key] ?? key).join('、') }}
        </span>
      </div>

      <el-form :disabled="disabled" label-width="96px" @submit.prevent>
        <el-form-item label="标题" required>
          <el-input v-model="form.title" :maxlength="LIMITS.topicTitle" show-word-limit placeholder="比如“东营智能机器人体验季”" />
        </el-form-item>
        <el-form-item label="副标题">
          <el-input v-model="form.subtitle" :maxlength="LIMITS.subtitle" show-word-limit placeholder="比如“到馆体验、赛事、研学合集”" />
        </el-form-item>
        <el-form-item label="发布方" required>
          <AuthorField v-model="form.publisher" />
        </el-form-item>
        <el-form-item label="城市" required>
          <CityPicker v-model="form.cityCode" />
        </el-form-item>
        <el-form-item label="起止日期" required class="topic-edit__field">
          <el-date-picker
            v-model="dates"
            type="daterange"
            value-format="YYYY-MM-DD"
            style="width: 320px; max-width: 100%; flex-grow: 0"
            range-separator="至"
            start-placeholder="开始（北京时间）"
            end-placeholder="结束（含当天）"
          />
        </el-form-item>
        <el-form-item label="封面">
          <MediaField v-model="form.coverUrl" kind="IMAGE" />
        </el-form-item>
        <el-form-item label="示例数据">
          <el-switch v-model="form.sample" />
        </el-form-item>
        <el-form-item label="本季活动" class="topic-edit__field">
          <TopicItemsField v-model="form.activities" kind="ACTIVITY" :city-code="form.cityCode"
            :limit="LIMITS.topicActivities" :disabled="disabled" />
        </el-form-item>
        <el-form-item label="到馆体验" class="topic-edit__field">
          <TopicItemsField v-model="form.venues" kind="VENUE" :city-code="form.cityCode"
            :limit="LIMITS.topicVenues" :disabled="disabled" />
        </el-form-item>
        <el-form-item label="相关内容" class="topic-edit__field">
          <TopicItemsField v-model="form.articles" kind="ARTICLE" :city-code="form.cityCode"
            :limit="LIMITS.topicArticles" :disabled="disabled" />
        </el-form-item>
        <el-form-item label="商家内容" class="topic-edit__field">
          <TopicItemsField v-model="form.merchantItems" kind="PRODUCT" :city-code="form.cityCode"
            :limit="LIMITS.topicMerchantItems" :disabled="disabled" />
        </el-form-item>
      </el-form>
      <el-alert v-if="problems.length" type="warning" :title="problems.join('；')" :closable="false" show-icon />
    </div>
  </PageSection>
</template>

<style scoped>
.topic-edit {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.topic-edit__status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  font-size: 13px;
  color: var(--admin-text-secondary);
}

.topic-edit__missing {
  color: var(--el-color-warning-dark-2);
}

@media (max-width: 520px) {
  .topic-edit__field {
    display: block;
  }

  .topic-edit__field :deep(.el-form-item__label) {
    justify-content: flex-start;
  }

  .topic-edit__field :deep(.el-range-input) {
    font-size: 12px;
  }
}
</style>
