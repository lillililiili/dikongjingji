<script setup lang="ts">
/**
 * 新建录播课草稿，填写子类目、名称、开课机构。
 */
import type { FormInstance } from 'element-plus'
import { computed, reactive, ref, watch } from 'vue'

import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'

import OrganizationSelect from './components/OrganizationSelect.vue'
import {
  emptyCreateForm,
  LIMITS,
  TOPIC_OPTIONS,
  type CourseApi,
  type CourseCreateForm,
  type OpsCourse,
} from './course-api'
import { createRules } from './course-rules'

const props = defineProps<{
  api: CourseApi
  open: boolean
  merchant?: boolean
}>()

const emit = defineEmits<{
  close: []
  created: [course: OpsCourse]
}>()

const formRef = ref<FormInstance>()
const form = reactive<CourseCreateForm>(emptyCreateForm())
const rules = computed(() => createRules(Boolean(props.merchant)))
const submitting = ref(false)

watch(() => props.open, (open) => {
  if (!open) return
  Object.assign(form, emptyCreateForm())
  formRef.value?.clearValidate()
})

async function submit(): Promise<void> {
  if (!formRef.value || submitting.value) return
  if (!(await formRef.value.validate().catch(() => false))) return
  const confirmed = await confirmAction({
    title: '确认新建课程',
    message: `新建录播课“${form.title.trim()}”？草稿上架后才会在 App 展示。`,
    confirmText: '新建',
  })
  if (!confirmed) return
  submitting.value = true
  try {
    const course = await props.api.create(form)
    notifyRecorded(`新建课程“${course.title}”`, '课程详情 · 改动记录')
    emit('created', course)
  } catch (failure) {
    showError(failure)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="open" title="新建课程" width="600px" :close-on-click-modal="false" @close="emit('close')">
    <el-form ref="formRef" :model="form" :rules="rules" label-width="96px">
      <el-form-item label="子类目" prop="topic">
        <el-radio-group v-model="form.topic">
          <el-radio v-for="option in TOPIC_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="课程名称" prop="title">
        <el-input v-model="form.title" :maxlength="LIMITS.title" show-word-limit
                  placeholder="App 上显示的名称" />
      </el-form-item>
      <el-form-item v-if="!merchant" label="开课机构" prop="organizationId">
        <OrganizationSelect v-model="form.organizationId" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">新建</el-button>
    </template>
  </el-dialog>
</template>
