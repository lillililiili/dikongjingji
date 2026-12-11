<script setup lang="ts">
import { ref } from 'vue'
import MediaField from '@/core/ops/MediaField.vue'
import { useMediaPreview } from '@/core/ops/use-media-preview'
import { tones, type FormProblems, type PromotionContent } from './promotions'

const content = defineModel<PromotionContent>({ required: true })
const props = defineProps<{ errors: FormProblems; legacy: boolean; targetImage?: string | null }>()
const emit = defineEmits<{ uploading: [value: boolean] }>()
const focusOpen = ref(false)
const { source } = useMediaPreview(() => focusOpen.value ? content.value.imageUrl : '')
function setFocus(event: MouseEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  if (!box.width || !box.height) return
  content.value.focusX = Math.max(0, Math.min(100, Math.round(100 * (event.clientX - box.left) / box.width)))
  content.value.focusY = Math.max(0, Math.min(100, Math.round(100 * (event.clientY - box.top) / box.height)))
}
</script>

<template>
  <el-form-item label="画面样式">
    <el-radio-group v-model="content.layout" aria-label="画面样式">
      <el-radio-button value="LEGACY" v-if="legacy">原有版式</el-radio-button>
      <el-radio-button value="CARD">图文模板</el-radio-button>
      <el-radio-button value="POSTER">整张海报</el-radio-button>
    </el-radio-group>
  </el-form-item>
  <el-form-item :label="content.layout === 'POSTER' ? '海报图片' : '轮播图片'" :error="props.errors.image" data-promotion-field="image">
    <MediaField v-model="content.imageUrl" upload-only :show-url="false" @uploading="emit('uploading', $event)" />
    <el-button v-if="targetImage && targetImage !== content.imageUrl" link type="primary" @click="content.imageUrl = targetImage">使用推广对象主图</el-button>
  </el-form-item>
  <div v-if="content.layout !== 'LEGACY' && content.imageUrl" class="artwork-focus">
    <el-button link type="primary" :aria-expanded="focusOpen" @click="focusOpen = !focusOpen">{{ focusOpen ? '收起裁切焦点' : '调整裁切焦点' }}</el-button>
    <div v-if="focusOpen" class="focus-controls">
      <span v-if="source" class="focus-image" @click="setFocus">
        <img :src="source" alt="点击图片选择希望保留的主体位置">
        <span class="focus-dot" :style="{ left: content.focusX+'%', top: content.focusY+'%' }" />
      </span>
      <label>水平位置 <input v-model.number="content.focusX" type="range" min="0" max="100"> <output>{{ content.focusX }}%</output></label>
      <label>垂直位置 <input v-model.number="content.focusY" type="range" min="0" max="100"> <output>{{ content.focusY }}%</output></label>
    </div>
  </div>
  <template v-if="content.layout !== 'POSTER'">
    <el-form-item label="推广标题" :error="errors.title" data-promotion-field="title">
      <el-input v-model="content.title" :type="content.layout === 'LEGACY' ? 'textarea' : 'text'" :maxlength="content.layout === 'LEGACY' ? 121 : 120" show-word-limit placeholder="输入标题，手机端自动换行" />
    </el-form-item>
    <el-form-item label="短说明（选填）">
      <el-input v-model="content.description" type="textarea" :rows="2" :maxlength="content.layout === 'LEGACY' ? 241 : 240" show-word-limit />
    </el-form-item>
    <div class="artwork-grid">
      <el-form-item label="角标（选填）"><el-input v-model="content.tag" maxlength="60" /></el-form-item>
      <el-form-item label="按钮文字" :error="errors.action" data-promotion-field="action"><el-input v-model="content.actionLabel" maxlength="60" /></el-form-item>
    </div>
    <el-form-item label="配色"><el-radio-group v-model="content.tone" aria-label="配色" size="small">
      <el-radio-button v-for="(label,key) in tones" :key="key" :value="key">{{ label }}</el-radio-button>
    </el-radio-group></el-form-item>
  </template>
  <el-form-item :label="content.layout === 'POSTER' ? '海报朗读名称' : '朗读名称'" :error="errors.alt" data-promotion-field="alt">
    <el-input v-model="content.imageAlt" maxlength="180" placeholder="读屏时告诉客户点击后前往哪里" />
  </el-form-item>
</template>

<style scoped>
.artwork-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.artwork-focus { margin: -8px 0 16px; }
.focus-controls { display: grid; gap: 8px; padding: 12px; background: #f6f8fb; border-radius: 6px; }
.focus-controls label { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.focus-controls input { width: min(170px, 45%); accent-color: var(--el-color-primary); }
.focus-controls output { min-width: 35px; }
.focus-image { justify-self: start; position: relative; max-width: 100%; overflow: hidden; line-height: 0; cursor: crosshair; }
.focus-image img { display: block; max-height: 140px; max-width: 100%; width: auto; }
.focus-dot { position: absolute; width: 16px; height: 16px; border: 2px solid #fff; border-radius: 50%; background: #1677ff; box-shadow: 0 0 0 1px #274968; transform: translate(-50%, -50%); pointer-events: none; }
@media(max-width: 580px) { .artwork-grid { grid-template-columns: 1fr; gap: 0; } }
</style>
