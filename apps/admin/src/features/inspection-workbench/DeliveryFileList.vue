<script setup lang="ts">
import { CircleCheckFilled, Close, FolderOpened, Loading, Upload } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import { formatBytes } from '@/core/ui/format'
import { countValid, fileProblem, quantityError, setFile, type DeliverySlot } from './delivery-draft'
import { fileMatchesType } from './inspection-rules'
import type { DeliveryFileType } from './inspection-workbench-api'

const props = defineProps<{
  files: DeliverySlot[]
  towerCount: number | null
  uploading: DeliveryFileType | null
  busy: boolean
  submitted: boolean
}>()

const selected = computed(() => props.files.filter(f => f.pending).length)
const accept = props.files.map(f => '.' + f.extension).join(',')
const batch = ref<HTMLInputElement>()
const dragging = ref(false)
const pickers: Partial<Record<DeliveryFileType, HTMLInputElement | null>> = {}

function choose(file: File, slot: DeliverySlot) {
  const error = fileProblem(file, slot.extension)
  if (error) {
    if (slot.pending) ElMessage.warning(error + '，已保留原文件')
    else slot.error = error
    return
  }
  setFile(slot, file)
}

// 批量选择只补缺项。不能凭本地文件顺序决定同类型的哪一份要发给客户。
function matchFiles(files: File[]) {
  const skipped = files.filter(file => !props.files.some(slot => fileMatchesType(file.name, slot.extension)))
  const warnings = skipped.length ? [`已跳过 ${skipped.length} 个非约定格式文件`] : []
  for (const slot of props.files) {
    const matches = files.filter(file => fileMatchesType(file.name, slot.extension))
    if (!matches.length) continue
    if (slot.pending || matches.length > 1) {
      warnings.push(`${slot.extension.toUpperCase()} ${slot.pending ? '已选择，如需替换请点更换' : '有多份，请单独选择一份'}`)
    } else if (matches[0]) choose(matches[0], slot)
  }
  if (warnings.length) ElMessage.warning(warnings.join('。'))
}

function select(event: Event, slot?: DeliverySlot) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (props.busy || !files[0]) return
  if (slot) choose(files[0], slot)
  else matchFiles(files)
}

function drop(event: DragEvent) {
  dragging.value = false
  if (!props.busy && event.dataTransfer) matchFiles(Array.from(event.dataTransfer.files))
}

const rows = computed(() => props.files.map(file => ({
  file,
  error: file.error || (!file.pending && props.submitted ? '请先选择文件' : quantityError(file, props.towerCount)),
  canCopy: file.type === 'POINT_KML' && !file.error && (file.pending || !props.submitted)
    && countValid(props.towerCount) && props.towerCount !== file.count,
})))
</script>

<template>
  <section aria-label="交付文件">
    <div class="file-heading">
      <h3>交付文件</h3>
      <span class="progress" :class="{ complete: selected === files.length }" aria-live="polite">
        已选 {{ selected }} / {{ files.length }}
      </span>
      <span class="file-tip">每类 1 份，单个不超过 1 GB<span v-if="files.length > 1">，可拖入下方自动匹配</span></span>
      <template v-if="files.length > 1">
        <input ref="batch" hidden type="file" multiple :accept="accept" :disabled="busy" @change="select($event)">
        <el-button :icon="FolderOpened" type="primary" plain :disabled="busy" @click="batch?.click()">批量选择</el-button>
      </template>
    </div>
    <slot />
    <div class="file-list" :class="{ dragging }" @dragover.prevent="dragging = !busy"
         @dragleave.self="dragging = false" @drop.prevent="drop">
      <div v-for="{ file, error, canCopy } in rows" :key="file.type" class="file-row" :class="{ invalid: error }">
        <div class="file-kind">
          <span :class="['format', file.extension]">{{ file.extension.toUpperCase() }}</span>
          <strong>{{ file.label }}</strong>
        </div>
        <div class="picker">
          <input :id="'delivery-' + file.type" :ref="el => { pickers[file.type] = el as HTMLInputElement | null }"
                 hidden type="file" :accept="'.' + file.extension" :disabled="busy"
                 @change="select($event, file)">
          <template v-if="file.pending">
            <span class="filename" :title="file.pending.originalName">{{ file.pending.originalName }}</span>
            <span v-if="uploading === file.type" class="state"><el-icon class="is-loading"><Loading /></el-icon>上传中</span>
            <span v-else-if="file.fileId" class="state complete"><el-icon><CircleCheckFilled /></el-icon>已上传</span>
            <span v-else class="size">{{ formatBytes(file.pending.file.size) }}</span>
          </template>
          <el-button :link="!!file.pending" :icon="file.pending ? undefined : Upload"
                     :aria-label="(file.pending ? '更换' : '选择') + file.label" :disabled="busy"
                     @click="pickers[file.type]?.click()">
            {{ file.pending ? '更换' : '选择文件' }}
          </el-button>
          <el-button v-if="file.pending" link :icon="Close" :aria-label="'移除' + file.label" :disabled="busy"
                     @click="setFile(file, null)" />
        </div>
        <div class="quantity">
          <span>{{ file.quantity }}</span>
          <el-input-number v-model="file.count" :controls="false" :aria-label="file.quantity"
                           :placeholder="file.type === 'POINT_KML' && towerCount != null ? '必填' : '选填'">
            <template #suffix>{{ file.unit }}</template>
          </el-input-number>
        </div>
        <div v-if="error" class="row-error" role="alert">
          {{ error }}
          <el-button v-if="canCopy" link type="primary" @click="file.count = towerCount">填入 {{ towerCount }}</el-button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.file-heading, .file-kind, .picker, .quantity, .state {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.file-heading { flex-wrap: wrap; gap: 8px 12px; margin-bottom: 12px; }
h3 { font-size: 15px; color: var(--admin-heading); margin: 0; }
.progress { font-size: 13px; color: var(--admin-brand-text); font-variant-numeric: tabular-nums; }
.file-tip { margin-left: auto; font-size: 12px; color: var(--admin-text-secondary); }
.file-list { position: relative; border: 1px solid var(--admin-border); border-radius: 6px; }
.dragging > * { pointer-events: none; }
.dragging::after {
  content: '松开鼠标，按文件格式匹配';
  position: absolute;
  inset: 0;
  z-index: 3;
  display: grid;
  place-items: center;
  color: var(--admin-brand-text);
  background: var(--admin-brand-surface);
  border: 1px dashed var(--el-color-primary);
  border-radius: inherit;
}

.file-row {
  display: grid;
  grid-template-columns: minmax(144px, 1.1fr) minmax(0, 2fr) auto;
  gap: 5px 20px;
  padding: 10px 16px;
  align-items: center;
}
.file-row + .file-row { border-top: 1px solid var(--admin-border-subtle); }
.file-kind strong { font-weight: 500; color: var(--admin-text); overflow-wrap: anywhere; line-height: 1.4; }
.format {
  flex: none;
  width: 44px;
  line-height: 25px;
  border-radius: 4px;
  text-align: center;
  font-weight: 650;
  font-size: 11px;
}
.zip { color: #934d08; background: #fff3db; }
.xlsx { color: #10734c; background: #e6f6ec; }
.kml { color: var(--admin-brand-text); background: var(--admin-brand-surface); }
.pdf { color: #be3731; background: #ffebea; }
.picker { gap: 8px; }
.picker .el-button { margin: 0; color: var(--admin-brand-text); }
.picker .el-button.is-disabled { color: var(--admin-text-muted); }
.filename { text-overflow: ellipsis; white-space: nowrap; overflow: hidden; color: var(--admin-text); }
.size, .state { flex: none; color: var(--admin-text-secondary); gap: 3px; font-size: 12px; }
.complete { color: #10734c; }
.quantity { font-size: 13px; justify-content: flex-end; }
.quantity .el-input-number { width: 110px; }
.row-error { grid-column: 2 / -1; color: var(--el-color-danger-dark-2); line-height: 1.5; overflow-wrap: anywhere; }
.invalid { background: #fff8f7; }

@media (max-width: 760px) {
  .file-heading .el-button { margin-left: auto; }
  .file-tip { order: 1; flex: 1 0 100%; }
  .file-row { grid-template-columns: 1fr auto; gap: 8px; padding: 12px; }
  .quantity { grid-area: 1 / 2; }
  .picker, .row-error { grid-column: 1 / -1; }
}
@media (max-width: 480px) {
  .file-heading { column-gap: 8px; }
  .file-heading .el-button { padding: 6px 8px; }
  .file-kind { grid-column: 1 / -1; }
  .quantity { grid-area: 3 / 1 / 4 / -1; justify-content: space-between; }
  .quantity .el-input-number { width: 60%; }
  .picker { justify-content: space-between; }
  .picker .el-button:not(.is-link) { width: 100%; }
}
</style>
