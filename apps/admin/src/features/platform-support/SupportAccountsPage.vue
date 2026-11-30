<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { errorMessage } from '@/core/http/api-error'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import PagedTable from '@/core/ui/PagedTable.vue'
import { usePagedList } from '@/core/ui/use-paged-list'
import { draftError, supportAccountsApi, type SupportAccount } from './support-accounts-api'

const api = supportAccountsApi(http)
const list = usePagedList((_, page, size) => api.list(page, size), {})
const draft = reactive({ loginName: '', displayName: '', password: '' })
const opened = ref(false)
const saving = ref(false)
const issue = ref('')
const disabling = ref('')
const statusLabels = { ACTIVE: '在用', LOCKED: '已锁定', DISABLED: '已停用' }
let key = ''

function openForm() {
  Object.assign(draft, { loginName: '', displayName: '', password: '' })
  issue.value = ''
  key = newIdempotencyKey()
  opened.value = true
}

async function submit() {
  if (saving.value) return
  issue.value = draftError(draft)
  if (issue.value) return
  saving.value = true
  try {
    await api.create({ ...draft, loginName: draft.loginName.trim(), displayName: draft.displayName.trim() }, key)
    opened.value = false
    ElMessage.success('客服账号已开通')
    await list.search()
  } catch (error) {
    issue.value = errorMessage(error)
  } finally {
    saving.value = false
  }
}

async function disable(row: SupportAccount) {
  if (disabling.value) return
  disabling.value = row.accountId
  try {
    await ElMessageBox.confirm(`停用「${row.displayName}」（${row.loginName}）后，其当前登录会话将立即失效。`, '停用客服账号', {
      confirmButtonText: '确认停用', cancelButtonText: '取消', type: 'warning',
    })
    await api.disable(row.accountId, newIdempotencyKey())
    ElMessage.success('客服账号已停用')
    await list.load()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(errorMessage(error))
  } finally {
    disabling.value = ''
  }
}

onMounted(list.load)
</script>

<template>
  <PageSection title="客服账号" description="管理本平台机构开通的专职客服。客服登录工作台后可处理会话、举报与反馈，并查询用户和订单。" traced>
    <template #actions>
      <el-button @click="list.load()">刷新</el-button>
      <el-button type="primary" @click="openForm">开通客服账号</el-button>
    </template>
    <PagedTable :items="list.items.value" :total="list.total.value" :page="list.page.value" :size="list.size.value"
      :loading="list.loading.value" :error="list.error.value" row-key="accountId" empty-text="尚未开通专职客服账号"
      @change-page="list.changePage" @change-size="list.changeSize" @retry="list.load()">
      <el-table-column prop="displayName" label="显示名" min-width="140" />
      <el-table-column prop="loginName" label="登录名" min-width="140" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">{{ statusLabels[(row as SupportAccount).status] }}</template>
      </el-table-column>
      <el-table-column label="开通时间" min-width="160">
        <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="100">
        <template #default="{ row }">
          <el-button v-if="row.status !== 'DISABLED'" link type="danger" :disabled="!!disabling" @click="disable(row as SupportAccount)">停用</el-button>
        </template>
      </el-table-column>
    </PagedTable>
    <el-dialog v-model="opened" title="开通客服账号" width="min(460px, 94vw)" :close-on-click-modal="false"
      :show-close="!saving" :close-on-press-escape="!saving" @closed="draft.password = ''">
      <el-form label-position="top" @submit.prevent="submit">
        <el-form-item label="显示名"><el-input v-model="draft.displayName" aria-label="显示名" maxlength="40" :disabled="saving" /></el-form-item>
        <el-form-item label="登录名"><el-input v-model="draft.loginName" aria-label="登录名" maxlength="32" autocomplete="off" :disabled="saving" /></el-form-item>
        <el-form-item label="登录口令"><el-input v-model="draft.password" aria-label="登录口令" maxlength="64" type="password" autocomplete="new-password" show-password :disabled="saving" /></el-form-item>
        <p>12–64 位，大小写字母、数字和英文符号至少包含三类。请将登录名和口令单独交给客服本人。</p>
        <el-alert v-if="issue" :title="issue" type="error" :closable="false" role="alert" />
      </el-form>
      <template #footer><el-button :disabled="saving" @click="opened = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">确认开通</el-button></template>
    </el-dialog>
  </PageSection>
</template>
