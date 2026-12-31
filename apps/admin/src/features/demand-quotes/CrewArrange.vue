<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { crewEnabled } from '@/core/release/external-services'
import { formatDateTime } from '@/core/ui/format'
import { refreshPendingNotices } from '@/features/ops-notices/refresh'
import { allowed, createCrewApi, type Action, type Crew, type CrewPage, type Source } from './crew-api'

const props = defineProps<Source & { refresh?: unknown; pending?: boolean }>()
const emit = defineEmits<{ state: [crew: Crew | null]; updated: [] }>()
const api = createCrewApi(http)
const data = shallowRef<CrewPage>()
const error = ref('')
const selected = shallowRef<Crew>()
const dialog = ref(false)
const action = ref<Action>('confirm')
const reason = ref('')
const team = ref('')
const pick = ref('')
const busy = ref(false)
const labels = { confirm: '确认主飞手及档期', review: '申请协调', team: '更新协作人员', propose: '推荐替代飞手' }
let sequence = 0

async function load(page = 1) {
  if (!crewEnabled) return
  const ticket = ++sequence
  error.value = ''
  try {
    const result = props.pending ? await api.pending(page) : await api.read({
      demandId: props.demandId, orderId: props.orderId, reservationId: props.reservationId,
    }, page)
    if (ticket !== sequence) return
    data.value = result
    if (page === 1) emit('state', result.items.find(item => item.taskKind === 'DEMAND') ?? null)
  } catch (failure) {
    if (ticket === sequence) error.value = errorMessage(failure)
  }
}

watch(() => [props.demandId, props.orderId, props.reservationId, props.refresh], (next, prev) => {
  if (prev && next.slice(0, 3).some((id, i) => id !== prev[i])) {
    dialog.value = false
    data.value = undefined
    emit('state', null)
  }
  void load()
}, { immediate: true })

function edit(crew: Crew, operation: Action) {
  selected.value = crew
  action.value = operation
  reason.value = pick.value = ''
  team.value = crew.team
  dialog.value = true
}

async function submit() {
  const crew = selected.value
  const op = action.value
  if (!crew || busy.value || !allowed(crew, op)) return
  const replace = op === 'propose'
  const explain = replace || op === 'review'
  if (replace && !pick.value) return ElMessage.warning('请选择同机构的在职飞手')
  if (explain && !reason.value.trim()) return ElMessage.warning('请说明本次需要协调的原因')
  busy.value = true
  const ticket = sequence
  try {
    await api.act(crew, op, {
      ...(explain && { reason: reason.value.trim() }),
      ...(replace && { pilotId: pick.value }),
      ...(!explain && { team: crew.count > 1 ? team.value.trim() : '' }),
    })
    refreshPendingNotices()
    if (ticket !== sequence) return
    dialog.value = false
    ElMessage.success(replace ? '已提交，等待客户确认' : '主飞手安排已更新')
    await load()
    emit('updated')
  } catch (failure) {
    if (ticket !== sequence) return
    ElMessage.error(errorMessage(failure))
    dialog.value = false
    await load()
  } finally { busy.value = false }
}
</script>

<template>
  <el-alert v-if="error" type="warning" :closable="false">
    作业人员安排暂不可用。{{ error }}
    <el-button link type="primary" @click="load()">重新加载</el-button>
  </el-alert>
  <section v-else-if="data?.items.length" class="crew" aria-label="飞行圈作业邀请">
    <div class="row">
      <strong>{{ pending ? '主飞手待确认与协调' : '飞行圈作业邀请' }}</strong>
      <el-tag v-if="pending" type="warning">{{ data.pendingCount }} 项</el-tag>
      <el-button class="refresh" link type="primary" @click="load()">刷新安排</el-button>
    </div>
    <article v-for="item in data.items" :key="item.id" :data-crew-id="item.id">
      <div class="row">
        <el-tag :type="item.status === 'OK' ? 'success' : 'warning'">{{ item.label }}</el-tag>
        <span v-if="pending">{{ item.city }} · {{ item.name }} · {{ item.scope }}</span>
        <b>{{ item.taskLabel }}</b>
        <router-link v-if="pending" :to="{ name: 'workbench-demand', params: { demandId: item.demandId } }">查看安排</router-link>
      </div>
      <template v-if="!pending">
        <div class="row">
          主飞手　{{ item.pilot.realName || item.pilot.name }}
          <span class="muted">{{ item.pilot.active ? item.pilot.license : '当前不可用' }} · 共 {{ item.count }} 人</span>
        </div>
        <p v-if="item.taskKind === 'DEMAND' && item.progress === 'CHOSEN'" class="muted">本项只影响后续未排期作业，已创建的批次分别安排。</p>
        <p v-if="item.team">协作人员　{{ item.team }}</p>
        <p v-if="item.candidate" class="status">
          推荐 {{ item.candidate.realName || item.candidate.name }}{{ item.candidate.active ? '' : '（当前不可用）' }}。
          等待客户确认，当前安排暂不能派工或开工。
        </p>
        <p v-if="item.reason" class="status">{{ item.reason }}</p>
        <p v-if="item.canEdit && item.status === 'WAIT'" class="muted">确认人选和档期后再报价。如无法安排，请先说明原因并申请协调。</p>
        <div v-if="item.canEdit" class="row">
          <template v-for="(label, op) in labels" :key="op">
            <el-button v-if="allowed(item, op)" size="small" :type="op === 'confirm' ? 'primary' : 'default'"
                       :disabled="busy" @click="edit(item, op)">{{ label }}</el-button>
          </template>
        </div>
        <details v-if="item.history.length">
          <summary>人员变更记录（{{ item.history.length }}）</summary>
          <p v-for="(event, i) in item.history" :key="i">{{ formatDateTime(event.at) }}　{{ event.text }}</p>
        </details>
      </template>
    </article>
    <el-pagination v-if="data.total > data.size" layout="prev, pager, next" :total="data.total" :page-size="data.size"
                   :current-page="data.page" :pager-count="5" @current-change="load" />
    <el-dialog v-model="dialog" :title="labels[action]" width="min(470px,94vw)" append-to-body
               :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy">
      <el-form v-if="selected" label-position="top">
        <p>{{ selected.taskLabel }} · 当前主飞手 {{ selected.pilot.realName || selected.pilot.name }}</p>
        <el-form-item v-if="action === 'propose'" label="本机构替代人选" required>
          <el-select v-model="pick" placeholder="请选择飞手" no-data-text="暂无其他可用飞手" filterable>
            <el-option v-for="member in data.choices.filter(m => m.id !== selected?.pilot.id)" :key="member.id"
                       :value="member.id" :label="(member.realName || member.name) + ' · ' + member.license" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="action === 'review' || action === 'propose'" label="协调原因" required>
          <el-input v-model="reason" type="textarea" :rows="3" maxlength="200" show-word-limit placeholder="说明档期或人员变动原因，请勿填写联系方式" />
        </el-form-item>
        <el-form-item v-else-if="selected.count > 1" label="协作人员与分工">
          <el-input v-model="team" maxlength="200" placeholder="填写班组及分工，请勿填写联系方式" />
        </el-form-item>
        <p v-if="action === 'confirm'">确认已核对飞手资格与档期。排期后直接指派，不开放抢单。</p>
        <p v-if="action === 'propose'">客户同意后才会改派，等待期间暂停本项派工与开工。</p>
      </el-form>
      <template #footer>
        <el-button :disabled="busy" @click="dialog = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="submit">{{ action === 'propose' ? '提交客户确认' : '确认' }}</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.crew { margin: 16px 0; padding: 14px 16px; border: 1px solid var(--admin-border); border-radius: 8px; background: var(--admin-surface-muted); }
.row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; overflow-wrap: anywhere; }
.row > .el-button { margin-left: 0; }
.row > .refresh { margin-left: auto; }
article { margin-top: 12px; border-top: 1px solid var(--admin-border); padding-top: 12px; }
article .row + .row, details { margin-top: 10px; }
.status { color: var(--el-color-warning-dark-2); }
p { overflow-wrap: anywhere; line-height: 1.6; margin: 8px 0; }
.muted, details { color: var(--admin-text-secondary); font-size: 13px; }
summary { cursor: pointer; }
a { color: var(--el-color-primary); text-decoration: none; }
</style>
