<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'

import { charCount } from '@/core/ui/format'

import type { ItemRow, ItemSectionMeta } from './inspection-catalog-rules'

const props = withDefaults(defineProps<{
  modelValue: ItemRow[]
  section: ItemSectionMeta
  disabled?: boolean
}>(), {
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: ItemRow[]]
}>()

const draft = ref('')
const editingIndex = ref<number | null>(null)
const editingText = ref('')
const editInputRef = ref<HTMLInputElement[] | HTMLInputElement | null>(null)

const full = computed(() => props.modelValue.length >= props.section.max)
const existingTitles = computed(() => new Set(props.modelValue.map((item) => item.title.trim())))

function makeRow(title: string): ItemRow {
  return { code: '', title, description: '', iconKey: '' }
}

function appendTitles(rawTitles: readonly string[]): void {
  if (props.disabled || full.value) return
  const next = [...props.modelValue]
  const seen = new Set(next.map((item) => item.title.trim()))
  for (const raw of rawTitles) {
    if (next.length >= props.section.max) break
    const title = raw.trim()
    if (!title || seen.has(title)) continue
    seen.add(title)
    next.push(makeRow(title))
  }
  if (next.length !== props.modelValue.length) {
    emit('update:modelValue', next)
  }
}

function commitDraft(): void {
  const parts = draft.value.split(/[、，,\n]+/).map((part) => part.trim()).filter(Boolean)
  if (!parts.length) return
  appendTitles(parts)
  draft.value = ''
}

function addPreset(preset: string): void {
  appendTitles([preset])
}

function removeAt(index: number): void {
  if (props.disabled) return
  if (editingIndex.value === index) cancelEdit()
  emit('update:modelValue', props.modelValue.filter((_, position) => position !== index))
}

function move(index: number, offset: number): void {
  if (props.disabled) return
  const target = index + offset
  if (target < 0 || target >= props.modelValue.length) return
  cancelEdit()
  const next = [...props.modelValue]
  ;[next[index], next[target]] = [next[target]!, next[index]!]
  emit('update:modelValue', next)
}

async function startEdit(index: number): Promise<void> {
  if (props.disabled) return
  editingIndex.value = index
  editingText.value = props.modelValue[index]?.title ?? ''
  await nextTick()
  const el = Array.isArray(editInputRef.value) ? editInputRef.value[0] : editInputRef.value
  el?.focus()
  el?.select()
}

function commitEdit(): void {
  const index = editingIndex.value
  if (index === null) return
  const trimmed = editingText.value.trim()
  editingIndex.value = null
  if (!trimmed) return
  const duplicate = props.modelValue.some((row, pos) => pos !== index && row.title.trim() === trimmed)
  if (duplicate) return
  emit('update:modelValue', props.modelValue.map((row, pos) => (pos === index ? { ...row, title: trimmed } : row)))
}

function cancelEdit(): void {
  editingIndex.value = null
  editingText.value = ''
}

function isTooLong(title: string): boolean {
  return charCount(title.trim()) > props.section.titleMax
}
</script>

<template>
  <section class="item-card" :data-section="section.key">
    <header class="item-card__header">
      <div class="item-card__title-row">
        <h3 class="item-card__title">{{ section.label }}</h3>
        <el-tag v-if="section.requiredForPublish" size="small" type="warning" effect="light">上架必填</el-tag>
        <el-tag v-else size="small" type="info" effect="plain">选填</el-tag>
        <span class="item-card__count">{{ modelValue.length }} / {{ section.max }}</span>
      </div>
      <p class="item-card__hint">{{ section.hint }}</p>
    </header>

    <div v-if="modelValue.length" :class="['item-card__tags', { 'item-card__tags--ordered': section.ordered }]">
      <template v-for="(row, index) in modelValue" :key="row.code || `${index}-${row.title}`">
        <div
          :class="[
            'tag-chip',
            {
              'tag-chip--step': section.ordered,
              'tag-chip--error': isTooLong(row.title),
            },
          ]"
        >
          <span v-if="section.ordered" class="tag-chip__step">{{ index + 1 }}</span>

          <input
            v-if="editingIndex === index"
            ref="editInputRef"
            v-model="editingText"
            class="tag-chip__edit-input"
            :maxlength="section.titleMax"
            @keydown.enter.prevent="commitEdit"
            @keydown.esc.prevent="cancelEdit"
            @blur="commitEdit"
          />
          <button
            v-else
            type="button"
            class="tag-chip__label"
            :disabled="disabled"
            title="点击修改名称"
            @click="startEdit(index)"
          >
            {{ row.title || '（未命名）' }}
          </button>

          <span v-if="modelValue.length > 1 && editingIndex !== index" class="tag-chip__moves">
            <button
              type="button"
              class="tag-chip__icon-btn"
              :disabled="disabled || index === 0"
              title="前移"
              @click="move(index, -1)"
            >
              ‹
            </button>
            <button
              type="button"
              class="tag-chip__icon-btn"
              :disabled="disabled || index === modelValue.length - 1"
              title="后移"
              @click="move(index, 1)"
            >
              ›
            </button>
          </span>

          <button
            v-if="editingIndex !== index"
            type="button"
            class="tag-chip__remove"
            :disabled="disabled"
            :aria-label="`删除${row.title}`"
            title="移除"
            @click="removeAt(index)"
          >
            ×
          </button>
        </div>
        <span v-if="section.ordered && index < modelValue.length - 1" class="tag-chip__arrow" aria-hidden="true">→</span>
      </template>
    </div>
    <div v-else class="item-card__empty">
      暂未添加{{ section.label }}，可在下方输入或点击常用项快速添加
    </div>

    <div class="item-card__composer">
      <el-input
        v-model="draft"
        size="small"
        clearable
        :maxlength="section.titleMax * 3"
        :placeholder="full ? `已达上限（${section.max} 项）` : section.placeholder"
        :disabled="disabled || full"
        @keydown.enter.prevent="commitDraft"
      />
      <el-button
        size="small"
        type="primary"
        plain
        :disabled="disabled || full || !draft.trim()"
        @click="commitDraft"
      >
        添加
      </el-button>
    </div>

    <div v-if="section.presets.length" class="item-card__presets">
      <span class="item-card__presets-label">常用：</span>
      <button
        v-for="preset in section.presets"
        :key="preset"
        type="button"
        :class="['preset-pill', { 'preset-pill--added': existingTitles.has(preset) }]"
        :disabled="disabled || full || existingTitles.has(preset)"
        @click="addPreset(preset)"
      >
        {{ existingTitles.has(preset) ? `✓ ${preset}` : `+ ${preset}` }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.item-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 10px;
  background: #fafbfd;
  transition: border-color 0.18s ease, background-color 0.18s ease;
}

.item-card:focus-within {
  border-color: var(--el-color-primary-light-5, #a0cfff);
  background: #ffffff;
}

.item-card__header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.item-card__title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.item-card__title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--admin-text, #1f2937);
  line-height: 20px;
}

.item-card__count {
  margin-left: auto;
  font-size: 12px;
  color: var(--admin-text-secondary, #6b7280);
  font-variant-numeric: tabular-nums;
}

.item-card__hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--admin-text-secondary, #6b7280);
}

.item-card__tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 34px;
}

.item-card__empty {
  display: flex;
  align-items: center;
  min-height: 34px;
  padding: 0 10px;
  border: 1px dashed var(--el-border-color, #dcdfe6);
  border-radius: 8px;
  font-size: 12px;
  color: var(--admin-text-secondary, #909399);
  background: rgba(255, 255, 255, 0.7);
}

.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 30px;
  padding: 2px 6px 2px 10px;
  border: 1px solid #dbe3ef;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.tag-chip--step {
  padding-left: 4px;
  border-color: #cfe0fc;
  background: #f4f8ff;
}

.tag-chip--error {
  border-color: var(--el-color-danger, #f56c6c);
  background: #fef0f0;
}

.tag-chip__step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--el-color-primary, #409eff);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

.tag-chip__label {
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: #1f2937;
  font-size: 13px;
  line-height: 22px;
  cursor: pointer;
  text-align: left;
  word-break: break-word;
}

.tag-chip__label:hover:not(:disabled) {
  color: var(--el-color-primary, #409eff);
}

.tag-chip__label:disabled {
  cursor: default;
}

.tag-chip__edit-input {
  width: 128px;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--el-color-primary, #409eff);
  border-radius: 4px;
  outline: none;
  font-size: 13px;
  color: #1f2937;
  background: #ffffff;
}

.tag-chip__moves {
  display: inline-flex;
  align-items: center;
  margin-left: 2px;
  border-left: 1px solid #e5ebf3;
  padding-left: 3px;
}

.tag-chip__icon-btn,
.tag-chip__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #8c98a9;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.tag-chip__icon-btn:hover:not(:disabled) {
  background: #edf2f9;
  color: #1f2937;
}

.tag-chip__remove:hover:not(:disabled) {
  background: #fee2e2;
  color: #dc2626;
}

.tag-chip__icon-btn:disabled,
.tag-chip__remove:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.tag-chip__arrow {
  color: #94a3b8;
  font-size: 13px;
  user-select: none;
}

.item-card__composer {
  display: flex;
  align-items: center;
  gap: 8px;
}

.item-card__presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.item-card__presets-label {
  font-size: 12px;
  color: var(--admin-text-secondary, #6b7280);
}

.preset-pill {
  padding: 2px 8px;
  border: 1px dashed #cbd5e1;
  border-radius: 999px;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.preset-pill:hover:not(:disabled) {
  border-style: solid;
  border-color: var(--el-color-primary, #409eff);
  color: var(--el-color-primary, #409eff);
  background: #ecf5ff;
}

.preset-pill--added {
  border-style: solid;
  border-color: #d1fae5;
  background: #ecfdf5;
  color: #059669;
  cursor: default;
}

.preset-pill:disabled:not(.preset-pill--added) {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
