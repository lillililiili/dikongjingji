<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { clearFormDraft, loadFormDraft, saveFormDraft } from '@/shared/platform/form-draft'
import {
  MP_MEDIA_PERMISSION_DENIED,
  MpMediaError,
  chooseMpImages,
  formatMpMediaErrorMessage,
} from '@/shared/platform/media'
import { openMpSetting, setMpUnloadAlert } from '@/shared/platform/navigation'

import LineIcon from '@/shared/ui/LineIcon.vue'

import MediaChoice from './MediaChoice.vue'
import PublishEditor from './PublishEditor.vue'
import type { knowledgeSubmissionApi } from '../../data/knowledge-submission-api'
import type { VideoSubmissionApi } from '../../data/video-submission-api'
import { PUBLISH_MAX_COVER_BYTES, type ContentVisibility } from '../../application/video-publish'
import {
  knowledgeFailure, knowledgeProblem, MAX_KNOWLEDGE_IMAGES,
} from '../../application/knowledge-publish'

const props = defineProps<{
  submit: typeof knowledgeSubmissionApi.submit
  upload: VideoSubmissionApi['upload']
  accessToken: string
  idempotencyKey: string
  cityCode: string
  cityName: string
}>()
const emit = defineEmits<{ back: []; submitted: []; mine: []; 'pick-city': [] }>()
const visibility = ref<ContentVisibility>('PUBLIC')
const title = ref('')
const licensed = ref(false)
const originalAuthor = ref('')
const sourceUrl = ref('')
function noLicenseApi() { uni.showToast({ title: '授权转载暂无接口', icon: 'none' }) }
const body = ref('')
const cover = ref('')
const photos = ref<string[]>([])
const failure = ref('')
const attempted = ref(false)
const validation = computed(() => attempted.value
  ? knowledgeProblem(props.cityCode, title.value, cover.value, body.value, photos.value.length)
  : null)
const progress = ref('')
const busy = computed(() => !!progress.value)
const uploaded = new Map<string, string>()

const KNOWLEDGE_DRAFT_KEY = 'knowledge-publish'
let knowledgeDraftTimer: ReturnType<typeof setTimeout> | null = null

const restoredKnowledgeDraft = loadFormDraft<{ title?: string; body?: string; licensed?: boolean; originalAuthor?: string; sourceUrl?: string }>(KNOWLEDGE_DRAFT_KEY)
if (restoredKnowledgeDraft && (restoredKnowledgeDraft.title?.trim() || restoredKnowledgeDraft.body?.trim() || restoredKnowledgeDraft.licensed)) {
  if (typeof uni !== 'undefined' && typeof uni.showModal === 'function') {
    uni.showModal({
      title: '恢复未发布草稿',
      content: '发现上次未发布的资讯草稿，是否恢复？',
      confirmText: '恢复',
      cancelText: '忽略',
      success: (res) => {
        if (res.confirm) {
          licensed.value = restoredKnowledgeDraft.licensed === true
          originalAuthor.value = restoredKnowledgeDraft.originalAuthor ?? ''
          sourceUrl.value = restoredKnowledgeDraft.sourceUrl ?? ''
          if (restoredKnowledgeDraft.title) title.value = restoredKnowledgeDraft.title
          if (restoredKnowledgeDraft.body) body.value = restoredKnowledgeDraft.body
        } else {
          clearFormDraft(KNOWLEDGE_DRAFT_KEY)
        }
      },
    })
  }
}

watch([title, body, licensed, originalAuthor, sourceUrl], ([t, b, reprint, author, link]) => {
  if (knowledgeDraftTimer) clearTimeout(knowledgeDraftTimer)
  if (!t.trim() && !b.trim() && !reprint) return clearFormDraft(KNOWLEDGE_DRAFT_KEY)
  knowledgeDraftTimer = setTimeout(() => {
    saveFormDraft(KNOWLEDGE_DRAFT_KEY, { title: t, body: b, licensed: reprint, originalAuthor: reprint ? author : undefined, sourceUrl: reprint ? link : undefined })
    knowledgeDraftTimer = null
  }, 500)
})

// #ifdef MP-WEIXIN
watch(
  () => Boolean(licensed.value || title.value.trim() || body.value.trim() || cover.value || photos.value.length),
  (dirty) => { setMpUnloadAlert(dirty, '内容尚未发布，确定离开吗？') },
)
onBeforeUnmount(() => {
  setMpUnloadAlert(false)
  if (knowledgeDraftTimer) clearTimeout(knowledgeDraftTimer)
})
// #endif

function pick(isCover: boolean) {
  if (busy.value) return
  const count = isCover ? 1 : MAX_KNOWLEDGE_IMAGES - photos.value.length
  if (count <= 0) return
  void chooseMpImages({ count, photoUsage: isCover ? 'cover' : 'article', sourceType: ['album', 'camera'] }).then((files) => {
    if (busy.value || files.length === 0) return
    if (files.some(file => file.size > PUBLISH_MAX_COVER_BYTES)) {
      failure.value = '每张图片不能超过 5 MB'
      return
    }
    const paths = files.slice(0, count).map(file => file.path)
    if (isCover) cover.value = paths[0] || cover.value
    else photos.value = [...new Set([...photos.value, ...paths])]
    failure.value = ''
  }, (err) => {
    if (err instanceof MpMediaError && err.code === MP_MEDIA_PERMISSION_DENIED) {
      uni.showModal({
        title: '需要相册或相机权限',
        content: '请在设置中开启权限后再选择图片',
        confirmText: '去设置',
        success: (res) => {
          if (res.confirm) openMpSetting()
        },
      })
      return
    }
    failure.value = formatMpMediaErrorMessage(err, '图片')
  })
}

async function publish() {
  if (licensed.value) return noLicenseApi()
  if (busy.value) return
  const draft = {
    cityCode: props.cityCode,
    title: title.value.trim(),
    body: body.value.trim(),
    visibility: visibility.value,
  }
  attempted.value = true
  if (validation.value) return
  failure.value = ''
  const paths = [cover.value, ...photos.value]
  try {
    // 重试时复用已上传的图片，顺序和同一个幂等键都保持不变。
    const urls: string[] = []
    for (const [index, path] of paths.entries()) {
      progress.value = '上传图片 ' + (index + 1) + '/' + paths.length
      const url = uploaded.get(path) || await props.upload(path, props.accessToken)
      uploaded.set(path, url)
      urls.push(url)
    }
    progress.value = '发布中…'
    await props.submit({ ...draft, coverUrl: urls[0]!, imageUrls: urls.slice(1) }, props.idempotencyKey, props.accessToken)
    if (knowledgeDraftTimer) clearTimeout(knowledgeDraftTimer)
    clearFormDraft(KNOWLEDGE_DRAFT_KEY)
    // #ifdef MP-WEIXIN
    setMpUnloadAlert(false)
    // #endif
    emit('submitted')
  } catch (error) {
    failure.value = knowledgeFailure(error)
    progress.value = ''
  }
}
</script>

<template>
  <PublishEditor
    v-model:title="title"
    v-model:body="body"
    v-model:visibility="visibility"
    kind="knowledge"
    :city="cityCode ? cityName || '当前城市' : ''"
    :pending="progress"
    :problem="failure || validation || ''"
    :retry="!!failure && !validation"
    @back="emit('back')"
    @mine="emit('mine')"
    @pick-city="emit('pick-city')"
    @publish="publish"
  >
    <MediaChoice
      kind="cover"
      test-id="knowledge-cover"
      label="添加封面"
      :hint="'JPG / PNG / WebP\n每张最大 5 MB'"
      :selected="cover ? '更换封面' : ''"
      :disabled="busy"
      @pick="pick(true)"
    >
      <image v-if="cover" class="cover" :src="cover" mode="aspectFill" lazy-load />
    </MediaChoice>
    <MediaChoice
      kind="extra"
      test-id="knowledge-add"
      :label="photos.length === MAX_KNOWLEDGE_IMAGES ? '配图已满' : '正文配图'"
      :hint="'选填 · ' + photos.length + '/' + MAX_KNOWLEDGE_IMAGES + '\n展示在文末'"
      :disabled="busy || photos.length >= MAX_KNOWLEDGE_IMAGES"
      @pick="pick(false)"
    />
    <template #photos>
      <view class="source-form">
        <view class="source-line">内容来源
          <button class="source-choice" :disabled="busy" :class="{ chosen: !licensed }" @tap="licensed = false">原创</button>
          <button class="source-choice" :disabled="busy" :class="{ chosen: licensed }" @tap="licensed = true">授权转载</button>
        </view>
        <template v-if="licensed">
          <input v-model="originalAuthor" class="source-field" placeholder="原作者或发布机构" :maxlength="80" />
          <input v-model="sourceUrl" class="source-field" placeholder="原文链接" :maxlength="1000" />
          <button class="source-choice" @tap="noLicenseApi">＋ 上传授权证明</button>
          <text class="source-note">转载仅可编辑草稿，暂不能提交审核。</text>
        </template>
      </view>
      <view v-if="photos.length" class="photos">
        <view v-for="(path, index) in photos" :key="path" class="photo">
          <image :src="path" mode="aspectFill" lazy-load />
          <button role="button" :aria-label="'删除配图 ' + (index + 1)" :disabled="busy" @click="photos.splice(index, 1)">
            <LineIcon name="close" :size="15" color="#fff" />
          </button>
        </view>
      </view>
    </template>
  </PublishEditor>
</template>

<style scoped>
.cover { position: absolute; inset: 0; width: 100%; height: 100%; }
.photos { margin-top: 12px; display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.photo { position: relative; padding-bottom: 100%; }
.photo > image { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 10px; }
.photo button {
  position: absolute;
  top: 0;
  right: 0;
  display: flex;
  justify-content: flex-end;
  align-items: flex-start;
  width: 44px;
  height: 44px;
  padding: 0;
  background: transparent;
  border-radius: 0 10px 0 0;
}
.photo button[disabled] { background: transparent; }
.photo button::after { border: none; }
.photo button :deep(.line-icon) { padding: 4px; background: rgba(20, 20, 24, .68); border-bottom-left-radius: 10px; }
.source-form { margin:14px 0; font-size:14px }
.source-line { display:flex; align-items:center; gap:10px }
.source-form .source-choice { margin:0; padding:0 12px; font-size:14px; line-height:36px; border-radius:18px; background:#f5f6f8; color:#525862 }
.source-form .chosen { background:#fff0e5; color:#b04300 }
.source-field { background:#f5f6f8; border-radius:10px; padding:10px; margin:10px 0 }
.source-note { display:block; color:#757a80; margin-top:8px; font-size:12px }
</style>
