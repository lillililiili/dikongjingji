<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import MediaField from '@/core/ops/MediaField.vue'
import { confirmAction, notifyRecorded } from '@/core/ui/feedback'

import { createSelectionApi, topics, type Desk, type Item, type MaterialInput, type Topic } from './selection-api'
import { authorized, autoPublishAdvice, coverAdvice, materialProblem, reviewAdvice, sourceProblem } from './selection-rules'

const props = defineProps<{ desk: Desk, mode: 'source' | 'material', item?: Item }>()
const emit = defineEmits<{ close: [], saved: [] }>()
const api = createSelectionApi(http)
const sourceMode = computed(() => props.mode === 'source')
const name = ref('')
const domain = ref('')
const licenseRef = ref('')
const allowReprint = ref(false)
const allowOriginalImage = ref(false)
const reprintAuthorized = ref(false)
const originalAuthor = ref('')
const imageAuthorized = ref(false)
const imageCredit = ref('')
const sourceId = ref(props.item?.sourceId ?? '')
const topic = ref<Topic>(props.item?.topic ?? 'LOW_ALTITUDE')
const category = ref<MaterialInput['category']>('TECHNOLOGY')
const title = ref(props.item?.title ?? '')
const url = ref(props.item?.url ?? '')
const evidence = ref('')
const coverUrl = ref('')
const date = ref('')
const confirmed = ref(false)
const uploading = ref(false)
const busy = ref(false)
const problem = ref('')
const available = computed(() => props.desk.sources.filter(row => authorized(row)))
const heading = sourceMode.value ? '登记来源' : (props.item ? '补充授权原件' : '登记供稿')

// 来源权限只约束自动供稿。手动登记每篇重新核实，换图后原图授权不沿用。
watch([sourceId, url], () => {
  reprintAuthorized.value = false
  imageAuthorized.value = false
})
watch(coverUrl, () => { imageAuthorized.value = false })
watch(reprintAuthorized, allowed => { if (!allowed) originalAuthor.value = '' })
watch(imageAuthorized, allowed => { if (!allowed) imageCredit.value = '' })
watch([sourceId, url, coverUrl, allowReprint, allowOriginalImage, reprintAuthorized, imageAuthorized], () => {
  confirmed.value = false
  problem.value = ''
})

function materialConfirmation(input: MaterialInput) {
  const text = input.reprintAuthorized ? '全文转载，署名“' + input.originalAuthor + '”。' : '根据原件生成摘要。'
  const picture = !input.coverUrl ? coverAdvice(props.desk)
    : input.imageAuthorized ? '使用原图，署名“' + input.imageCredit + '”。' : '使用已上传的稿件专用图。'
  const review = input.coverUrl || props.desk.coverReady ? reviewAdvice : '千问对终稿统一审核一次，未通过即停止。'
  const publish = props.desk.autoPublish ? autoPublishAdvice : '本次试跑仅在后台展示结果。'
  return '《' + input.title + '》提交后无法修改。' + text + picture + review + publish
}

async function save() {
  if (!props.desk.canManage || busy.value || uploading.value) return
  if (props.item && (props.item.mode !== 'LICENSED' || props.item.status !== 'FOUND')) return
  if (!confirmed.value) {
    problem.value = '请先核实并确认授权范围'
    return
  }
  const time = date.value ? date.value + '+08:00' : ''
  const source = {
    name: name.value.trim(), domain: domain.value.trim().toLowerCase(), licenseRef: licenseRef.value.trim(),
    allowReprint: allowReprint.value, allowOriginalImage: allowOriginalImage.value,
    expiresAt: time, rightsConfirmed: true as const,
  }
  const material: MaterialInput = {
    sourceId: sourceId.value, topic: topic.value, category: category.value,
    title: title.value.trim(), url: url.value.trim(), publishedAt: time, evidence: evidence.value.trim(),
    reprintAuthorized: reprintAuthorized.value, originalAuthor: reprintAuthorized.value ? originalAuthor.value.trim() : null,
    coverUrl: coverUrl.value || null, imageAuthorized: imageAuthorized.value,
    imageCredit: imageAuthorized.value ? imageCredit.value.trim() : null, rightsConfirmed: true,
  }
  problem.value = sourceMode.value ? sourceProblem(source) : materialProblem(material, props.desk.sources)
  if (problem.value) return
  busy.value = true
  try {
    const message = sourceMode.value
      ? source.domain + ' 的自动供稿' + (source.allowReprint ? '允许转载原文' : '仅允许摘要')
        + (source.allowOriginalImage ? '，可使用原图。' : '，不可使用原图。') + '请核对授权编号与到期时间。'
      : materialConfirmation(material)
    if (!await confirmAction({ title: '确认' + heading + '？', message, confirmText: heading })) return
    if (sourceMode.value) await api.register(source)
    else await api.submit(material)
    notifyRecorded(sourceMode.value ? '登记来源' : '提交供稿')
    emit('saved')
  } catch (error) {
    problem.value = errorMessage(error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="true" :title="heading" :width="sourceMode ? 510 : 680" :close-on-click-modal="false"
    :close-on-press-escape="!busy && !uploading" :show-close="!busy && !uploading" @close="emit('close')">
    <el-form label-position="top" :disabled="busy" @submit.prevent>
      <template v-if="sourceMode">
        <el-form-item label="来源名称" required>
          <el-input v-model="name" maxlength="40" placeholder="填写供稿机构全称" />
        </el-form-item>
        <el-form-item label="授权域名" required>
          <el-input v-model="domain" maxlength="180" placeholder="仅填写域名，不含 https:// 和路径" />
        </el-form-item>
        <el-form-item label="授权凭证编号" required>
          <el-input v-model="licenseRef" maxlength="100" placeholder="填写可追溯的合同或授权书编号" />
        </el-form-item>
      </template>
      <template v-else>
        <el-form-item label="授权来源" required>
          <el-select v-model="sourceId" :disabled="!!item" filterable placeholder="选择授权有效的来源">
            <el-option v-for="row in available" :key="row.id" :value="row.id" :label="row.name + ' · ' + row.domain" />
          </el-select>
        </el-form-item>
        <el-form-item label="原文链接" required>
          <el-input v-model="url" maxlength="400" :readonly="!!item" placeholder="与授权来源域名一致的完整 HTTPS 地址" />
        </el-form-item>
        <div class="permission-line">
          <el-checkbox v-model="reprintAuthorized" data-testid="reprint-authorized" class="rights">已获许可，直接转载全文</el-checkbox>
          <span v-if="!reprintAuthorized" class="hint">未勾选时仅生成摘要</span>
        </div>
        <el-form-item label="原文标题" required>
          <el-input v-model="title" :maxlength="reprintAuthorized ? 60 : 120" show-word-limit />
        </el-form-item>
        <el-form-item v-if="reprintAuthorized" label="原作者署名" required>
          <el-input v-model="originalAuthor" data-testid="original-author" maxlength="60" placeholder="按原文填写作者或机构名称" />
        </el-form-item>
        <div class="classification">
          <el-form-item label="选题方向" required>
            <el-select v-model="topic" :disabled="!!item">
              <el-option v-for="(label, key) in topics" :key="key" :value="key" :label="label" />
            </el-select>
          </el-form-item>
          <el-form-item label="App 分类" required>
            <el-select v-model="category">
              <el-option label="技术" value="TECHNOLOGY" />
              <el-option label="新品" value="NEW_PRODUCT" />
            </el-select>
          </el-form-item>
        </div>
      </template>
      <el-form-item :label="sourceMode ? '授权到期时间（北京时间）' : '原文发布时间（北京时间）'" required>
        <el-date-picker v-model="date" type="datetime" value-format="YYYY-MM-DD[T]HH:mm:ss"
          :placeholder="sourceMode ? '选择将来的时间' : '选择过去 30 天内的时间'" />
      </el-form-item>
      <template v-if="sourceMode">
        <el-form-item label="自动供稿权限（可选）">
          <div class="permissions">
            <el-checkbox v-model="allowReprint" data-testid="allow-reprint">允许转载原文</el-checkbox>
            <el-checkbox v-model="allowOriginalImage" data-testid="allow-image">允许使用原图</el-checkbox>
          </div>
          <div class="hint">按授权凭证设置自动供稿的权限上限。未勾选的用途不开放，手动供稿逐篇核验。</div>
        </el-form-item>
      </template>
      <template v-else>
        <el-form-item :label="reprintAuthorized ? '原文全文' : '授权原件内容'" required>
          <el-input v-model="evidence" type="textarea" :rows="5" maxlength="6000" show-word-limit
            :placeholder="reprintAuthorized ? '请完整填写获准转载的正文，保留原文段落。' : '至少 150 字，包含原发日期、原文事实和适用条件。请勿粘贴搜索摘要。'" />
        </el-form-item>
        <el-form-item label="供稿配图（可选）">
          <MediaField v-model="coverUrl" upload-only :show-url="false" :disabled="busy" @uploading="uploading = $event" />
          <template v-if="coverUrl">
            <el-checkbox v-model="imageAuthorized" class="rights" data-testid="image-authorized">已获许可，使用原文配图</el-checkbox>
            <div v-if="!imageAuthorized" class="hint">这张图片将作为稿件专用图，请确认拥有使用权。</div>
          </template>
          <div v-else class="hint">{{ coverAdvice(desk) }}</div>
        </el-form-item>
        <el-form-item v-if="imageAuthorized" label="图片署名" required>
          <el-input v-model="imageCredit" data-testid="image-credit" maxlength="60" placeholder="按授权要求填写摄影者或机构名称" />
        </el-form-item>
      </template>
      <el-checkbox v-model="confirmed" class="rights" data-testid="rights-confirmed">
        <template v-if="sourceMode">我已核实该来源的检索、摘要和 App 传播授权，所选权限符合授权凭证。</template>
        <template v-else>我已核实本篇{{ reprintAuthorized ? '全文转载' : '摘要生成' }}{{ coverUrl ? '、配图使用' : '' }}及 App 传播授权。</template>
      </el-checkbox>
    </el-form>
    <template #footer>
      <div v-if="problem" class="problem" role="alert">{{ problem }}</div>
      <el-button :disabled="busy || uploading" @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" :disabled="uploading || !confirmed" @click="save">{{ heading }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.permissions, .permission-line { display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: center; }
.permissions .el-checkbox, .permission-line .rights { margin: 0; }
.permission-line { margin-bottom: 12px; }
.hint { font-size: 13px; line-height: 1.6; color: var(--el-text-color-regular); }
.el-form-item .hint { width: 100%; margin-top: 6px; }
.media-field + .rights { margin-top: 8px; }
.classification { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.rights { height: auto; white-space: normal; }
.rights :deep(.el-checkbox__label) { line-height: 1.6; }
.problem { margin-bottom: 10px; color: var(--el-color-danger); text-align: left; overflow-wrap: anywhere; }
@media (max-width: 480px) {
  .classification { display: block; }
  :deep(.media-field) { flex-wrap: wrap; }
  :deep(.media-field__controls) { flex: 1 1 170px; }
}
</style>
