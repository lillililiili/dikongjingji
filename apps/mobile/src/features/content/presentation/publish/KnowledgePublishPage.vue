<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { NEWS_CATEGORIES, newsLabel } from '../../application/content-view'
import {
  declarationProblem, knowledgeFailure, knowledgeProblem, MAX_KNOWLEDGE_IMAGES, restoreKnowledgeDraft,
} from '../../application/knowledge-publish'
import { PUBLISH_MAX_COVER_BYTES } from '../../application/video-publish'
import type { KnowledgeDraft, knowledgeSubmissionApi } from '../../data/knowledge-submission-api'
import type { VideoSubmissionApi } from '../../data/video-submission-api'
import CreatorHeader from './CreatorHeader.vue'

const props = defineProps<{
  api: typeof knowledgeSubmissionApi
  upload: VideoSubmissionApi['upload']
  accessToken: string
  idempotencyKey: string
  draftId: string
  reviseId: string
  cityCode: string
  cityName: string
}>()
const emit = defineEmits<{ back: []; submitted: [saved: boolean]; mine: [] }>()
const form = ref<KnowledgeDraft>({
  title: '', body: '', coverUrl: '', imageUrls: [], category: null, cityCode: props.cityCode || 'ALL',
  source: 'ORIGINAL', originalAuthor: '', sourceUrl: '', proofId: null, aiGenerated: null,
  rightsConfirmed: false, draftRevision: 0, revisionOf: null,
})
const proofPath = ref('')
const progress = ref('')
const failed = ref('')
const preview = ref(false)
const attempted = ref(false)
const loading = ref(!!(props.draftId || props.reviseId))
const cities = ref<{ name: string; code: string }[]>([])
const citiesFailed = ref(false)
const busy = computed(() => !!progress.value)
const licensed = computed(() => form.value.source === 'LICENSED')
const originalAuthor = computed({
  get: () => form.value.originalAuthor ?? '',
  set: (value: string) => { form.value.originalAuthor = value },
})
const sourceUrl = computed({
  get: () => form.value.sourceUrl ?? '',
  set: (value: string) => { form.value.sourceUrl = value },
})
const region = computed(() => {
  const code = form.value.cityCode
  if (code === 'ALL') return '全国'
  return cities.value.find(c => c.code === code)?.name || (code === props.cityCode && props.cityName) || code
})
const validation = computed(() => {
  if (!attempted.value) return null
  const d = form.value
  return knowledgeProblem(d.cityCode, d.title, d.coverUrl, d.body, d.imageUrls.length)
    || declarationProblem(d, !!proofPath.value)
})
// 仅用临时本地路径作预览。恢复时保留原图绑定，未发布的图片不能匿名读取。
const uploaded = new Map<string, string>()
const restored = new Set<string>()
const snapshot = () => JSON.stringify([form.value, proofPath.value])
let original = snapshot()

async function loadCities() {
  citiesFailed.value = false
  try {
    const directory = await platformCityApi.load()
    cities.value = directory.openCities ?? directory.provinces.flatMap(p => p.cities.filter(c => c.serviceStatus === 'OPEN'))
  } catch {
    citiesFailed.value = true
  }
}

function chooseCity(event: { detail: { value: number | string } }) {
  const choice = cities.value[Number(event.detail.value)]
  if (choice) form.value.cityCode = choice.code
}

async function restore() {
  if (!loading.value) return
  failed.value = ''
  try {
    const draft = props.draftId
      ? (await props.api.drafts(props.accessToken)).find(item => item.id === props.draftId)?.draft
      : await props.api.revise(props.reviseId, props.accessToken)
    if (!draft) throw new Error('稿件不存在')
    form.value = restoreKnowledgeDraft(draft)
    for (const url of [draft.coverUrl, ...draft.imageUrls].filter(Boolean)) {
      uploaded.set(url, url)
      restored.add(url)
    }
    original = snapshot()
    loading.value = false
  } catch {
    failed.value = '无法读取稿件，请重试或返回我的发布查看'
  }
}
onMounted(() => { void loadCities(); void restore() })

function pick(kind: 'cover' | 'photos' | 'proof') {
  if (busy.value) return
  const count = kind === 'photos' ? MAX_KNOWLEDGE_IMAGES - form.value.imageUrls.length : 1
  if (count <= 0) return
  uni.chooseImage({
    count, sizeType: ['compressed'], sourceType: ['album', 'camera'],
    success: result => {
      if (busy.value) return
      const files = Array.isArray(result.tempFiles) ? result.tempFiles : []
      if (files.some(file => file.size > PUBLISH_MAX_COVER_BYTES)) {
        failed.value = '每张图片不能超过 5 MB'
        return
      }
      const paths = result.tempFilePaths.slice(0, count)
      const first = paths[0]
      if (!first) return
      if (kind === 'cover') form.value.coverUrl = first
      if (kind === 'photos') form.value.imageUrls = [...new Set([...form.value.imageUrls, ...paths])]
      if (kind === 'proof') {
        proofPath.value = first
        form.value.proofId = null
      }
      failed.value = ''
    },
  })
}

async function send(save: boolean) {
  if (busy.value || loading.value) return
  failed.value = ''
  attempted.value = !save
  if (validation.value) {
    preview.value = false
    return
  }
  const draft = { ...form.value, imageUrls: [...form.value.imageUrls], rightsConfirmed: !save && form.value.rightsConfirmed }
  if (save && !draft.title.trim() && !draft.body.trim() && !draft.coverUrl && !draft.imageUrls.length) {
    failed.value = '请先添加标题、正文或图片'
    return
  }
  if (!licensed.value) Object.assign(draft, { originalAuthor: null, sourceUrl: null, proofId: null })
  try {
    if (licensed.value && proofPath.value && !draft.proofId) {
      progress.value = '上传私有授权凭证…'
      draft.proofId = await props.api.uploadProof(proofPath.value, props.accessToken)
      form.value.proofId = draft.proofId
    }
    const paths = [draft.coverUrl, ...draft.imageUrls].filter(Boolean)
    for (const [index, path] of paths.entries()) {
      if (uploaded.has(path)) continue
      progress.value = '上传图片 ' + (index + 1) + '/' + paths.length
      uploaded.set(path, await props.upload(path, props.accessToken))
    }
    draft.coverUrl = uploaded.get(draft.coverUrl) ?? ''
    draft.imageUrls = draft.imageUrls.map(url => uploaded.get(url)!)
    if (save) {
      progress.value = '保存中…'
      const saved = await props.api.save(props.idempotencyKey, draft, props.accessToken)
      form.value.draftRevision = saved.revision
    } else {
      progress.value = '提交审核中…'
      await props.api.submit(draft, props.idempotencyKey, props.accessToken)
    }
    original = snapshot()
    emit('submitted', save)
  } catch (error) {
    failed.value = progress.value === '上传私有授权凭证…' && (error as { status?: number })?.status === 400
      ? '凭证请使用清晰的 JPG 或 PNG 图片，最大 5 MB' : knowledgeFailure(error)
  } finally {
    progress.value = ''
  }
}

function leave() {
  if (busy.value) return
  if (preview.value) { preview.value = false; return }
  if (original === snapshot()) { emit('back'); return }
  uni.showModal({
    title: '保存这篇资讯？', content: '保存后可在“我的发布”中继续编辑。',
    confirmText: '存草稿', cancelText: '放弃修改',
    success: ({ confirm }) => { if (confirm) void send(true); else emit('back') },
  })
}
defineExpose({ leave })
</script>

<template>
  <view class="write" data-testid="knowledge-write">
    <CreatorHeader :title="preview ? '投稿预览' : '资讯投稿'" test-id="knowledge-write" @back="leave">
      <button class="accent" data-testid="knowledge-mine" :disabled="busy" @click="emit('mine')">我的发布</button>
    </CreatorHeader>
    <view v-if="loading" class="status">
      {{ failed || '正在读取稿件…' }}
      <button v-if="failed" class="accent" @click="restore">重新加载</button>
    </view>
    <template v-else>
      <view v-if="preview" class="canvas preview" data-testid="knowledge-preview">
        <text class="headline">{{ form.title || '未命名资讯' }}</text>
        <text class="hint">{{ newsLabel(form.category) }} · {{ region }} · {{ licensed ? '授权转载' : '用户原创' }}{{ form.aiGenerated ? ' · 含 AI 生成内容' : '' }}</text>
        <image v-if="form.coverUrl && !restored.has(form.coverUrl)" :src="form.coverUrl" mode="widthFix" />
        <text v-else-if="form.coverUrl" class="hint">已上传封面</text>
        <text class="copy">{{ form.body }}</text>
        <view v-for="(url, index) in form.imageUrls" :key="url">
          <image v-if="!restored.has(url)" :src="url" mode="widthFix" />
          <text v-else class="hint">已上传配图 {{ index + 1 }}</text>
        </view>
        <text v-if="licensed" class="hint">原作者 {{ form.originalAuthor }} · 原文 {{ form.sourceUrl }}</text>
      </view>
      <view v-else class="canvas">
        <view class="row">
          <input v-model="form.title" class="headline" placeholder="输入资讯标题" :maxlength="60" :disabled="busy"
                 aria-label="资讯标题" data-testid="knowledge-title" />
          <text class="hint">{{ Array.from(form.title).length }}/60</text>
        </view>
        <view class="row categories">
          <text>分类</text>
          <button v-for="c in NEWS_CATEGORIES" :key="c.code" class="pill" :class="{ on: form.category === c.code }"
                  :aria-pressed="form.category === c.code" :disabled="busy" :data-testid="'knowledge-category-' + c.code"
                  @click="form.category = c.code">{{ c.label }}</button>
        </view>
        <button class="row cover" :disabled="busy" data-testid="knowledge-cover" @click="pick('cover')">
          <view class="tile">
            <image v-if="form.coverUrl && !restored.has(form.coverUrl)" :src="form.coverUrl" mode="aspectFill" />
            <text v-else-if="form.coverUrl">已上传</text>
            <LineIcon v-else name="plus" :size="24" color="#8c9199" />
          </view>
          <view>{{ form.coverUrl ? '更换封面' : '添加封面' }}<text class="hint">建议用横图，每张不超过 5 MB</text></view>
        </button>
        <view class="row">
          <text>来源</text>
          <button class="choice" :class="{ selected: !licensed }" :disabled="busy" :aria-pressed="!licensed"
                  data-testid="knowledge-original" @click="form.source = 'ORIGINAL'; form.rightsConfirmed = false">原创</button>
          <button class="choice" :class="{ selected: licensed }" :disabled="busy" :aria-pressed="licensed"
                  data-testid="knowledge-licensed" @click="form.source = 'LICENSED'; form.rightsConfirmed = false">授权转载</button>
        </view>
        <view v-if="licensed" class="license">
          <input v-model="originalAuthor" :disabled="busy" :maxlength="40" placeholder="原作者或原机构"
                 aria-label="原作者" data-testid="knowledge-author" />
          <input v-model="sourceUrl" :disabled="busy" :maxlength="420" placeholder="公开原文链接（https://）"
                 aria-label="原文链接" data-testid="knowledge-url" />
          <button class="accent" data-testid="knowledge-proof" :disabled="busy" @click="pick('proof')">
            {{ form.proofId || proofPath ? '已附授权凭证 · 更换' : '＋ 添加授权凭证' }}
          </button>
          <text class="hint">仅供平台核验。请遮挡无关个人信息，上传一张 JPG 或 PNG 图片，最大 5 MB。</text>
        </view>
        <view class="body">
          <textarea v-model="form.body" :disabled="busy" :maxlength="3000" auto-height :cursor-spacing="145"
                    placeholder="输入正文，分享你的观察和经验…" aria-label="资讯正文" data-testid="knowledge-body" />
          <view class="row">
            <button class="accent" data-testid="knowledge-add" :disabled="busy || form.imageUrls.length >= MAX_KNOWLEDGE_IMAGES"
                    @click="pick('photos')">＋ 文末配图 {{ form.imageUrls.length }}/9</button>
            <text class="hint">{{ Array.from(form.body).length }}/3000</text>
          </view>
          <view v-if="form.imageUrls.length" class="photos">
            <view v-for="(url, index) in form.imageUrls" :key="url" class="tile">
              <image v-if="!restored.has(url)" :src="url" mode="aspectFill" />
              <text v-else>配图 {{ index + 1 }}</text>
              <button :aria-label="'移除配图 ' + (index + 1)" :disabled="busy" @click="form.imageUrls.splice(index, 1)">×</button>
            </view>
          </view>
        </view>
        <view class="row">
          <text>可见范围</text>
          <button class="pill" :class="{ on: form.cityCode === 'ALL' }" data-testid="knowledge-all" :disabled="busy"
                  @click="form.cityCode = 'ALL'">全国</button>
          <picker v-if="cities.length" mode="selector" :range="cities" range-key="name" :disabled="busy"
                  :value="Math.max(0, cities.findIndex(c => c.code === form.cityCode))" @change="chooseCity">
            <view class="pill" :class="{ on: form.cityCode !== 'ALL' }">{{ form.cityCode === 'ALL' ? '指定城市' : region }} ▾</view>
          </picker>
          <button v-else class="accent" :disabled="busy" @click="loadCities">{{ citiesFailed ? '重新加载城市' : region }}</button>
        </view>
        <view class="row">
          <text>含 AI 生成内容</text>
          <button class="choice" :class="{ selected: form.aiGenerated === true }" :disabled="busy" data-testid="knowledge-ai-yes"
                  :aria-pressed="form.aiGenerated === true" @click="form.aiGenerated = true">是</button>
          <button class="choice" :class="{ selected: form.aiGenerated === false }" :disabled="busy" data-testid="knowledge-ai-no"
                  :aria-pressed="form.aiGenerated === false" @click="form.aiGenerated = false">否</button>
        </view>
        <button class="rights choice" :class="{ selected: form.rightsConfirmed }" role="checkbox" :aria-checked="form.rightsConfirmed"
                data-testid="knowledge-rights" :disabled="busy" @click="form.rightsConfirmed = !form.rightsConfirmed">
          {{ licensed ? '我已获得图文转载及在平台发布的授权' : '我确认图文为本人原创并授权平台发布' }}
        </button>
      </view>
      <view class="bar">
        <text v-if="failed || validation" class="error" role="alert" data-testid="knowledge-error">{{ failed || validation }}</text>
        <text v-else class="hint" role="status">{{ progress || '平台审核通过后公开，请勿发布他人隐私或广告' }}</text>
        <view class="actions">
          <button :disabled="busy" data-testid="knowledge-save" @click="send(true)">存草稿</button>
          <button :disabled="busy" data-testid="knowledge-toggle-preview" @click="preview = !preview">{{ preview ? '继续编辑' : '预览' }}</button>
          <button :disabled="busy" class="submit" data-testid="knowledge-submit" @click="send(false)">提交审核</button>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.write {
  min-height: 100vh;
  padding-bottom: calc(132px + env(safe-area-inset-bottom));
  font-size: 15px;
  color: #21242c;
  background: white;
  box-sizing: border-box;
}
button, button[disabled] { margin: 0; padding: 0; color: inherit; background: transparent; font: inherit; line-height: 1.5; border-radius: 0; }
button::after { border: 0; }
button[disabled] { opacity: .65; }
button.accent { display: flex; align-items: center; justify-content: center; min-height: 40px; font-size: 14px; color: #c14d00; font-weight: 600; }
.status { text-align: center; padding: 38px 18px; }
.canvas { margin: 0 4.5vw; }
.row { display: flex; align-items: center; min-height: 56px; gap: 14px; border-bottom: 1px solid #efeff2; }
.row > text:first-child { flex: 1; }
.row .hint { margin-left: auto; }
.headline { flex: 1; font-size: 20px; line-height: 1.42; font-weight: 650; min-width: 0; min-height: 54px; }
.hint, .error { display: block; font-size: 12px; line-height: 1.6; color: #747984; }
.categories { gap: 6px; }
.pill { display: block; min-width: 0; background: #f3f5f8; color: #494e59; border-radius: 18px; padding: 7px 12px; line-height: 1.4; font-size: 14px; }
.categories .pill { flex: 1; padding: 7px 0; }
.pill.on { background: #fff0e4; color: #b94400; font-weight: 600; }
.cover { width: 100%; text-align: left; padding: 14px 0; font-weight: 600; }
.cover .hint { margin-top: 4px; font-weight: 400; }
.tile {
  position: relative; display: flex; align-items: center; justify-content: center; width: 92px; height: 57px;
  border-radius: 8px; background: #f5f6f8; overflow: hidden; color: #606675; font-size: 12px;
}
.tile image { width: 100%; height: 100%; }
.choice { display: flex; gap: 7px; align-items: center; min-height: 44px; }
.choice::before { content: ''; flex: none; width: 17px; height: 17px; border-radius: 50%; border: 1px solid #bcc1c8; box-sizing: border-box; }
.selected::before { border: 5px solid #f65b09; }
.rights { text-align: left; color: #4b5361; font-size: 14px; margin-top: 10px; }
.license { background: #fafbfc; padding: 4px 12px 12px; border-radius: 10px; }
.license input { height: 46px; border-bottom: 1px solid #e8ebf1; font-size: 14px; }
.body textarea { width: 100%; margin: 16px 0 0; line-height: 1.8; min-height: 165px; font-size: 16px; }
.body .row { min-height: 45px; }
.photos { display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 12px 0; }
.photos .tile { width: 100%; height: 19vw; }
.tile button { position: absolute; top: 0; right: 0; border-bottom-left-radius: 10px; width: 26px; color: white; font-size: 18px; background: rgba(0,0,0,.55); }
.bar { z-index: 10; position: fixed; bottom: 0; left: 0; right: 0; padding: 8px 4.5vw calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid #eee; background: white; text-align: center; }
.error { color: #bc2718; }
.actions { display: flex; gap: 9px; margin-top: 8px; }
.actions button { flex: 1; background: #f3f5f8; border-radius: 23px; line-height: 44px; font-weight: 600; }
.actions .submit { flex: 1.65; background: #f75b09; color: white; }
.preview { display: flex; flex-direction: column; gap: 14px; overflow-wrap: anywhere; padding-top: 12px; }
.preview .headline { min-height: 0; }
.preview image { width: 100%; border-radius: 10px; }
.copy { white-space: pre-wrap; line-height: 1.8; font-size: 16px; }
@media (max-width: 350px) {
  .row { gap: 6px; }
  .categories .pill { font-size: 13px; }
  .cover .tile { width: 76px; }
}
</style>
