<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref, shallowRef } from 'vue'

import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { errorMessage } from '@/core/http/api-error'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'

import {
  STAFF_ROLE_LABELS,
  createProviderStaffApi,
  type ProviderStaff,
  type ProviderStaffApi,
  type ProviderStaffRole,
} from './workbench-staff-api'

const props = defineProps<{
  api?: ProviderStaffApi
}>()

const api = props.api ?? createProviderStaffApi(http)
const LOGIN_NAME_PATTERN = /^[a-z][a-z0-9_-]{3,31}$/

const rows = shallowRef<ProviderStaff[]>([])
const maxStaff = ref(50)
const loading = ref(false)
const loadError = ref('')
const search = ref('')
const statusFilter = ref('')
const page = ref(1)
const pageSize = 20

const activeAdminCount = computed(() =>
  rows.value.filter((r) => r.role === 'ADMIN' && r.status === 'ACTIVE').length,
)

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter(
    (row) =>
      (!statusFilter.value || row.status === statusFilter.value)
      && (!q || row.displayName.toLowerCase().includes(q) || row.loginName.toLowerCase().includes(q)),
  )
})

const visible = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize),
)

const editorOpen = ref(false)
const editing = shallowRef<ProviderStaff | null>(null)
const draft = ref<{ loginName: string; displayName: string; role: ProviderStaffRole }>({
  loginName: '',
  displayName: '',
  role: 'STAFF',
})
const saving = ref(false)
const formError = ref('')
const issuedPassword = ref<{ title: string; loginName: string; displayName: string; password: string } | null>(null)

let lastPayload = ''
let idempotencyKey = ''

async function load(): Promise<void> {
  loading.value = true
  try {
    const res = await api.list()
    rows.value = res.items
    maxStaff.value = res.maxStaff
    page.value = Math.max(1, Math.min(page.value, Math.max(1, Math.ceil(filtered.value.length / pageSize))))
    loadError.value = ''
  } catch (err) {
    loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

function openCreate(): void {
  editing.value = null
  draft.value = { loginName: '', displayName: '', role: 'STAFF' }
  formError.value = ''
  lastPayload = ''
  editorOpen.value = true
}

function openEdit(row: ProviderStaff): void {
  editing.value = row
  draft.value = {
    loginName: row.loginName,
    displayName: row.displayName,
    role: row.role,
  }
  formError.value = ''
  lastPayload = ''
  editorOpen.value = true
}

async function save(): Promise<void> {
  if (saving.value) return
  const loginName = draft.value.loginName.trim()
  const displayName = draft.value.displayName.trim()
  const role = draft.value.role
  if (!editing.value && !LOGIN_NAME_PATTERN.test(loginName)) {
    formError.value = '登录账号名需以小写字母开头，4–32 位小写字母、数字、下划线或短横线'
    return
  }
  if (!displayName || Array.from(displayName).length > 40) {
    formError.value = '请填写 1–40 字的员工姓名'
    return
  }
  const payload = JSON.stringify([editing.value?.userId ?? null, editing.value?.version ?? null, loginName, displayName, role])
  if (payload !== lastPayload) {
    lastPayload = payload
    idempotencyKey = newIdempotencyKey()
  }
  saving.value = true
  formError.value = ''
  try {
    if (editing.value) {
      await api.update(editing.value, { displayName, role }, idempotencyKey)
      ElMessage.success('员工信息已更新')
    } else {
      const created = await api.create({ loginName, displayName, role }, idempotencyKey)
      if (created.initialPassword) {
        issuedPassword.value = {
          title: '员工账号已开通',
          loginName: created.staff.loginName,
          displayName: created.staff.displayName,
          password: created.initialPassword,
        }
      } else {
        ElMessage.success('员工账号已开通')
      }
    }
    editorOpen.value = false
    await load()
  } catch (err) {
    formError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

async function toggleStatus(row: ProviderStaff): Promise<void> {
  if (saving.value) return
  const disabling = row.status === 'ACTIVE'
  const verb = disabling ? '停用' : '启用'
  if (
    !(await confirmAction({
      title: `${verb}员工账号`,
      danger: disabling,
      confirmText: `确认${verb}`,
      message: disabling
        ? `停用“${row.displayName}（${row.loginName}）”后，该员工无法登录工作台或 App，当前在线会话立即下线。`
        : `启用后，“${row.displayName}（${row.loginName}）”可重新登录本机构工作台。`,
    }))
  ) {
    return
  }
  saving.value = true
  try {
    await api.changeStatus(row, disabling ? 'DISABLED' : 'ACTIVE', newIdempotencyKey())
    ElMessage.success(`员工账号已${verb}`)
    await load()
  } catch (err) {
    showError(err)
  } finally {
    saving.value = false
  }
}

async function resetPassword(row: ProviderStaff): Promise<void> {
  if (saving.value) return
  if (
    !(await confirmAction({
      title: '重置员工密码',
      danger: true,
      confirmText: '确认重置',
      message: `为“${row.displayName}（${row.loginName}）”生成随机新密码并退出其现有登录。新密码仅显示一次。`,
    }))
  ) {
    return
  }
  saving.value = true
  try {
    const res = await api.resetPassword(row, newIdempotencyKey())
    if (res.initialPassword) {
      issuedPassword.value = {
        title: '员工密码已重置',
        loginName: res.staff.loginName,
        displayName: res.staff.displayName,
        password: res.initialPassword,
      }
    }
    await load()
  } catch (err) {
    showError(err)
  } finally {
    saving.value = false
  }
}

async function removeStaff(row: ProviderStaff): Promise<void> {
  if (saving.value || row.status !== 'DISABLED' || row.self) return
  if (
    !(await confirmAction({
      title: '删除已停用员工账号',
      danger: true,
      confirmText: '确认删除',
      message: `删除“${row.displayName}（${row.loginName}）”后，该账号从员工名册移除并释放登录名，其在职期间的历史在线时长记录仍保留在「团队在线时长」中。`,
    }))
  ) {
    return
  }
  saving.value = true
  try {
    await api.remove(row, newIdempotencyKey())
    ElMessage.success('已删除该员工账号')
    await load()
  } catch (err) {
    showError(err)
  } finally {
    saving.value = false
  }
}

function isSoleActiveAdmin(row: ProviderStaff): boolean {
  return row.role === 'ADMIN' && row.status === 'ACTIVE' && activeAdminCount.value <= 1
}

onMounted(() => {
  void load()
})
</script>

<template>
  <PageSection
    title="员工账号管理"
    :description="`管理本机构工作台员工（当前 ${rows.length} / ${maxStaff} 人）。可设多名机构管理员，至少保留 1 名在用管理员；普通员工可使用全部日常经营菜单，不能管理员工或查看团队在线时长。`"
  >
    <template #actions>
      <el-button
        type="primary"
        data-testid="wb-staff-create"
        :disabled="rows.length >= maxStaff"
        @click="openCreate"
      >
        新增员工
      </el-button>
      <el-button @click="load()">刷新</el-button>
    </template>

    <el-alert v-if="loadError" type="error" :title="loadError" :closable="false" show-icon class="err-box">
      <el-button size="small" @click="load()">重新加载</el-button>
    </el-alert>

    <div class="toolbar">
      <el-input
        v-model="search"
        clearable
        maxlength="40"
        placeholder="搜索姓名或登录账号名"
        style="width: 240px"
        data-testid="wb-staff-search"
        @input="page = 1"
      />
      <el-select v-model="statusFilter" style="width: 140px" @change="page = 1">
        <el-option label="全部状态" value="" />
        <el-option label="在职启用" value="ACTIVE" />
        <el-option label="已停用" value="DISABLED" />
      </el-select>
    </div>

    <el-table v-loading="loading" :data="visible" row-key="userId" border stripe empty-text="暂无员工账号">
      <el-table-column label="员工姓名" min-width="160">
        <template #default="{ row }">
          <span class="name-cell">
            <span>{{ (row as ProviderStaff).displayName }}</span>
            <el-tag v-if="(row as ProviderStaff).self" size="small" type="info" effect="plain">本人</el-tag>
          </span>
        </template>
      </el-table-column>
      <el-table-column label="登录账号名" min-width="160" prop="loginName" />
      <el-table-column label="岗位角色" width="135">
        <template #default="{ row }">
          <el-tag :type="(row as ProviderStaff).role === 'ADMIN' ? 'primary' : 'info'" size="small" effect="plain">
            {{ STAFF_ROLE_LABELS[(row as ProviderStaff).role].label }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="105">
        <template #default="{ row }">
          <el-tag :type="(row as ProviderStaff).status === 'ACTIVE' ? 'success' : 'warning'" size="small">
            {{ (row as ProviderStaff).status === 'ACTIVE' ? '在用' : '已停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="创建时间" width="160">
        <template #default="{ row }">{{ formatDateTime((row as ProviderStaff).createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="260" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" data-testid="wb-staff-edit" @click="openEdit(row as ProviderStaff)">
            编辑
          </el-button>
          <el-button
            v-if="!(row as ProviderStaff).self"
            link
            :type="(row as ProviderStaff).status === 'ACTIVE' ? 'warning' : 'success'"
            :disabled="(row as ProviderStaff).status === 'ACTIVE' && isSoleActiveAdmin(row as ProviderStaff)"
            @click="toggleStatus(row as ProviderStaff)"
          >
            {{ (row as ProviderStaff).status === 'ACTIVE' ? '停用' : '启用' }}
          </el-button>
          <el-button
            v-if="(row as ProviderStaff).status === 'ACTIVE'"
            link
            type="primary"
            @click="resetPassword(row as ProviderStaff)"
          >
            重置密码
          </el-button>
          <el-button
            v-if="(row as ProviderStaff).status === 'DISABLED' && !(row as ProviderStaff).self"
            link
            type="danger"
            data-testid="wb-staff-delete"
            @click="removeStaff(row as ProviderStaff)"
          >
            删除
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <div v-if="filtered.length > pageSize" class="pager">
      <el-pagination
        v-model:current-page="page"
        :page-size="pageSize"
        :total="filtered.length"
        layout="total, prev, pager, next"
        background
      />
    </div>

    <!-- 新增 / 编辑员工弹窗 -->
    <el-dialog
      v-model="editorOpen"
      :title="editing ? '编辑员工信息' : '新增员工账号'"
      width="480px"
      destroy-on-close
    >
      <el-alert v-if="formError" type="error" :title="formError" :closable="false" show-icon class="err-box" />
      <el-form label-position="top" @submit.prevent="save">
        <el-form-item label="登录账号名">
          <el-input
            v-model="draft.loginName"
            :disabled="editing !== null"
            maxlength="32"
            placeholder="小写字母开头，4–32 位小写字母、数字、_ 或 -"
            data-testid="wb-staff-login-input"
          />
        </el-form-item>
        <el-form-item label="员工姓名">
          <el-input
            v-model="draft.displayName"
            maxlength="40"
            placeholder="1–40 字，例如：客服小张"
            data-testid="wb-staff-name-input"
          />
        </el-form-item>
        <el-form-item label="岗位角色">
          <el-radio-group v-model="draft.role" data-testid="wb-staff-role-input">
            <el-radio
              value="STAFF"
              :disabled="editing !== null && isSoleActiveAdmin(editing)"
            >
              普通员工
            </el-radio>
            <el-radio value="ADMIN">机构管理员</el-radio>
          </el-radio-group>
          <p class="role-hint">{{ STAFF_ROLE_LABELS[draft.role].hint }}</p>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editorOpen = false">取消</el-button>
        <el-button type="primary" :loading="saving" data-testid="wb-staff-save" @click="save">
          保存
        </el-button>
      </template>
    </el-dialog>

    <!-- 一次性初始密码弹窗 -->
    <el-dialog
      :model-value="issuedPassword !== null"
      :title="issuedPassword?.title ?? '员工初始密码'"
      width="440px"
      :close-on-click-modal="false"
      @close="issuedPassword = null"
    >
      <template v-if="issuedPassword">
        <el-alert
          type="warning"
          title="初始密码仅在本次弹窗显示一次，服务端只保存加密摘要，请立即复制转交员工。"
          :closable="false"
          show-icon
          class="err-box"
        />
        <el-descriptions :column="1" border>
          <el-descriptions-item label="员工姓名">{{ issuedPassword.displayName }}</el-descriptions-item>
          <el-descriptions-item label="登录账号名">{{ issuedPassword.loginName }}</el-descriptions-item>
          <el-descriptions-item label="一次性密码">
            <code class="pwd-code" data-testid="wb-staff-issued-password">{{ issuedPassword.password }}</code>
          </el-descriptions-item>
        </el-descriptions>
      </template>
      <template #footer>
        <el-button type="primary" @click="issuedPassword = null">我已复制保存</el-button>
      </template>
    </el-dialog>
  </PageSection>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.err-box {
  margin-bottom: 12px;
}

.name-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.role-hint {
  margin: 6px 0 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: #8c8c8c;
}

.pwd-code {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.5px;
  user-select: all;
}
</style>
