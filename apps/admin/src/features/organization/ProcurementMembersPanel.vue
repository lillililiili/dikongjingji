<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import type { OpsOrganizationDetail } from './organization-api'
import type { Procurement, ProcurementApi, ProcurementMember, ProcurementRole } from './procurement-api'
import ProcurementGrantDialog from './ProcurementGrantDialog.vue'

const props = defineProps<{ api: ProcurementApi, detail: OpsOrganizationDetail }>()
const emit = defineEmits<{ changed: [] }>()
const procurement = shallowRef<Procurement>()
const loading = ref(false)
const error = ref('')
const granting = ref(false)
const editing = ref(false)
const credential = ref<{ loginName: string, password: string } | null>(null)
const roleLabels: Record<ProcurementRole, string> = { ADMIN: '采购管理员', MEMBER: '普通成员' }
const adminCount = computed(() => procurement.value?.members.filter(m => m.role === 'ADMIN').length ?? 0)
const active = computed(() => props.detail.organization.status === 'ACTIVE')

async function load() {
  loading.value = true
  error.value = ''
  try { procurement.value = await props.api.read() }
  catch (e) { error.value = errorMessage(e) }
  finally { loading.value = false }
}

function granted(result: Procurement, account: typeof credential.value) {
  procurement.value = result
  granting.value = false
  credential.value = account
  emit('changed')
}

async function updateMember(member: ProcurementMember, role: ProcurementRole | null) {
  if (editing.value) return
  editing.value = true
  try {
    const action = role ? '修改采购角色' : '移除采购成员'
    const message = role
      ? `将「${member.loginName}」的采购角色改为${roleLabels[role]}？`
      : `移除后「${member.loginName}」将失去本企业的采购身份和企业订单查看权限。确认移除？`
    if (!await confirmAction({ title: action, message, confirmText: '确认', danger: role !== 'ADMIN' })) return
    procurement.value = role ? await props.api.changeRole(member.accountId, role) : await props.api.remove(member.accountId)
    notifyRecorded(action)
  } catch (e) { showError(e) }
  finally { editing.value = false }
}

onMounted(load)
</script>

<template>
  <div v-loading="loading">
    <el-result v-if="error" icon="error" :title="error">
      <template #extra><el-button @click="load">重新加载采购成员</el-button></template>
    </el-result>
    <template v-else-if="procurement">
      <div class="procurement-actions">
        <p v-if="procurement.procurementEnabled">采购成员可以在 App 切换到本企业、代表企业下单，并查看企业订单摘要。</p>
        <p v-else>开通时请指定首位采购管理员。已有机构账号可直接授权，员工继续用原账号登录 App。</p>
        <el-button type="primary" :disabled="!active || editing" @click="granting = true">
          {{ procurement.procurementEnabled ? '添加采购成员' : '开通企业采购' }}
        </el-button>
      </div>
      <el-table v-if="procurement.procurementEnabled" :data="procurement.members" row-key="accountId" border empty-text="尚无采购成员">
        <el-table-column prop="loginName" label="用户名" min-width="140" />
        <el-table-column prop="displayName" label="显示名" min-width="140" />
        <el-table-column label="采购角色" width="130">
          <template #default="{ row }">{{ roleLabels[(row as ProcurementMember).role] }}</template>
        </el-table-column>
        <el-table-column label="操作" min-width="240">
          <template #default="{ row }">
            <span v-if="row.role === 'ADMIN' && adminCount === 1" class="hint">需保留一位采购管理员</span>
            <template v-else>
              <el-button link type="primary" :disabled="editing || !active"
                         @click="updateMember(row as ProcurementMember, row.role === 'ADMIN' ? 'MEMBER' : 'ADMIN')">
                {{ row.role === 'ADMIN' ? '设为普通成员' : '设为管理员' }}
              </el-button>
              <el-button link type="danger" :disabled="editing || !active"
                         @click="updateMember(row as ProcurementMember, null)">移除</el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>
      <ProcurementGrantDialog v-if="granting" :api="api" :detail="detail" :procurement="procurement"
                              @close="granting = false" @granted="granted" />
      <el-dialog :model-value="!!credential" title="采购账号已建好" width="460px" :close-on-click-modal="false"
                 :close-on-press-escape="false" @close="credential = null">
        <template v-if="credential">
          <p>请将用户名和初始密码交给本人。初始密码只展示这一次。</p>
          <el-descriptions :column="1" border>
            <el-descriptions-item label="用户名">{{ credential.loginName }}</el-descriptions-item>
            <el-descriptions-item label="初始密码"><code>{{ credential.password }}</code></el-descriptions-item>
          </el-descriptions>
        </template>
        <template #footer><el-button type="primary" @click="credential = null">已转告，关闭</el-button></template>
      </el-dialog>
    </template>
  </div>
</template>

<style scoped>
.procurement-actions { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
.procurement-actions p, .hint { margin: 0; font-size: 13px; color: var(--admin-text-secondary); }
</style>
