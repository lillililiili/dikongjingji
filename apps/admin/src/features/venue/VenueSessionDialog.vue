<script setup lang="ts">
/**
 * 单场新增 / 编辑场次：起止时间一律按北京时间（“YYYY-MM-DD HH:mm”）。
 * 新建时选好开始时间后默认按项目时长自动推算结束时间，也可手动改成任意时长；
 * 编辑已有预约的场次时锁住开始、结束时间，仅允许调整本场名额（且不低于已约人数）。
 */
import { computed, reactive, ref, watch } from 'vue'

import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'

import type { OpsVenueProject, OpsVenueSession, VenueApi, VenueSessionDraft } from './venue-api'
import { addBeijingMinutes, sessionDraftOf, VENUE_LIMITS, venueSessionProblem } from './venue-rules'

const props = defineProps<{
  api?: VenueApi
  venueId?: string
  open: boolean
  project: Pick<OpsVenueProject, 'name' | 'durationMinutes' | 'capacity'> & { projectId?: string } | null
  /** 编辑已落库的场次。 */
  session?: OpsVenueSession | null
  /** 新建场馆页面暂存的单场排期。 */
  initial?: VenueSessionDraft | null
}>()

const emit = defineEmits<{
  close: []
  saved: [session: OpsVenueSession]
  staged: [draft: VenueSessionDraft]
}>()

const form = reactive<{ startsAt: string, endsAt: string, capacity: number | null }>({
  startsAt: '',
  endsAt: '',
  capacity: 8,
})
const endTouched = ref(false)
const submitted = ref(false)
const busy = ref(false)

const editing = computed(() => Boolean(props.session || props.initial))
const timesLocked = computed(() => (props.session?.bookedCount ?? 0) > 0 || (props.session?.activeBookingCount ?? 0) > 0)
const minCapacity = computed(() => Math.max(1, props.session?.bookedCount ?? 1))

watch(
  () => [props.open, props.session, props.initial, props.project] as const,
  ([open, session, initial, project]) => {
    if (!open || !project) return
    const seed = sessionDraftOf(session ?? initial ?? null, project.capacity)
    form.startsAt = seed.startsAt
    form.endsAt = seed.endsAt
    form.capacity = seed.capacity
    endTouched.value = Boolean(session || initial)
    submitted.value = false
  },
  { immediate: true },
)

function onStartChange(next: string | null): void {
  const value = next ?? ''
  form.startsAt = value
  if (value && (!endTouched.value || !form.endsAt) && props.project) {
    form.endsAt = addBeijingMinutes(value, props.project.durationMinutes)
  }
}

function onEndChange(next: string | null): void {
  form.endsAt = next ?? ''
  endTouched.value = Boolean(form.endsAt)
}

function fillByDuration(): void {
  if (!form.startsAt || !props.project || timesLocked.value) return
  form.endsAt = addBeijingMinutes(form.startsAt, props.project.durationMinutes)
  endTouched.value = false
}

const problem = computed(() => venueSessionProblem(form, {
  minCapacity: minCapacity.value,
  timesLocked: timesLocked.value,
}))

async function save(): Promise<void> {
  submitted.value = true
  if (!props.project || problem.value || form.capacity === null || busy.value) return
  const draft: VenueSessionDraft = {
    startsAt: form.startsAt,
    endsAt: form.endsAt,
    capacity: form.capacity,
  }
  if (!props.api || !props.venueId || !props.project.projectId) {
    emit('staged', draft)
    return
  }
  const current = props.session
  const confirmed = await confirmAction({
    title: current ? '确认修改场次' : '确认新增场次',
    message: current
      ? `保存后该场次更新为 ${draft.startsAt}–${draft.endsAt}，名额 ${draft.capacity} 人。`
      : `给“${props.project.name}”新增 ${draft.startsAt}–${draft.endsAt}（${draft.capacity} 人），默认在售。`,
    confirmText: '保存',
  })
  if (!confirmed) return
  busy.value = true
  try {
    const result = current
      ? await props.api.updateSession(props.venueId, current.sessionId, draft, current.version)
      : await props.api.createSession(props.venueId, props.project.projectId, draft)
    notifyRecorded(current ? '修改场次' : '新增场次')
    emit('saved', result)
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="open"
    :title="`${editing ? '编辑场次' : '新增场次'} · ${project?.name ?? ''}`"
    width="540px"
    append-to-body
    @close="emit('close')"
  >
    <el-alert
      v-if="timesLocked"
      type="info"
      :closable="false"
      show-icon
      class="alert"
      :title="`这一场已有预约（已占 ${session?.bookedCount ?? 0} 个名额）：开始和结束时间不能修改，仅可调整名额。`"
    />
    <el-form label-width="96px">
      <el-form-item label="开始时间" required>
        <el-date-picker
          :model-value="form.startsAt"
          type="datetime"
          format="YYYY-MM-DD HH:mm"
          value-format="YYYY-MM-DD HH:mm"
          placeholder="选择开始时间（北京时间）"
          :disabled="timesLocked"
          @update:model-value="onStartChange"
        />
      </el-form-item>
      <el-form-item label="结束时间" required>
        <div class="end-row">
          <el-date-picker
            :model-value="form.endsAt"
            type="datetime"
            format="YYYY-MM-DD HH:mm"
            value-format="YYYY-MM-DD HH:mm"
            placeholder="选择结束时间（北京时间）"
            :disabled="timesLocked"
            @update:model-value="onEndChange"
          />
          <el-button
            v-if="!timesLocked && project"
            link
            type="primary"
            :disabled="!form.startsAt"
            @click="fillByDuration"
          >
            按项目时长（{{ project.durationMinutes }} 分钟）推算
          </el-button>
        </div>
      </el-form-item>
      <el-form-item label="本场名额" required>
        <el-input-number
          v-model="form.capacity"
          :min="minCapacity"
          :max="VENUE_LIMITS.maxCapacity"
          :step="1"
          step-strictly
        />
        <span class="hint">项目默认每场 {{ project?.capacity }} 人</span>
      </el-form-item>
    </el-form>
    <el-alert v-if="submitted && problem" type="warning" :title="problem" :closable="false" show-icon />
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" @click="save">{{ venueId ? '保存' : '保存场次' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.alert {
  margin-bottom: 12px;
}

.end-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.hint {
  margin-left: 10px;
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
