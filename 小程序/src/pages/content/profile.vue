<script setup lang="ts">
import { onShow, onUnload } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { accountToken, leaveAccountPage, onAccountUnauthorized } from '@/features/account/application/account-host'
import { readProfile, saveProfile, type ProfileDraft, type UserProfile } from '@/features/content/data/profile-api'
import ProfileEditor from '@/features/content/presentation/profile/ProfileEditor.vue'
import { getBookingAuthContext, sameBookingAccountToken } from '@/features/inspection/application/service-flow/booking-auth-context'
import { ApiRequestError } from '@/shared/http/public-api-request'

const route = '/pages/content/profile'
const profile = ref<UserProfile | null>(null)
const pending = ref(false)
const error = ref('')
let owner: string | null = null
let revision = 0

function current(request: number): boolean {
  if (request !== revision) return false
  if (sameBookingAccountToken(owner, getBookingAuthContext().getAccessToken())) return true
  void load()
  return false
}

function failed(request: number, reason: unknown): void {
  if (request !== revision) return
  const http = reason instanceof ApiRequestError ? reason : null
  const token = getBookingAuthContext().getAccessToken()
  if (http?.status === 401 && (!token || sameBookingAccountToken(owner, token))) {
    onAccountUnauthorized()
    return
  }
  if (!current(request)) return
  pending.value = false
  if (!profile.value) error.value = '个人资料加载失败，请重试'
  else if (http?.code === 'CONTENT_PROFILE_BLOCKED') error.value = '昵称或简介含联系方式或不允许发布的内容，请修改后再保存'
  else if (http?.status === 413) error.value = '头像不能超过 5 MB'
  else if (http?.status === 400 || http?.status === 415) error.value = '请检查资料和照片，头像仅支持 JPG、PNG 格式'
  else error.value = '保存失败，请检查网络后重试'
}

async function load(): Promise<void> {
  const request = ++revision
  profile.value = null
  error.value = ''
  owner = accountToken(route)
  if (!owner) return
  pending.value = true
  try {
    const result = await readProfile(owner)
    if (!current(request)) return
    profile.value = result
    pending.value = false
  } catch (reason) {
    failed(request, reason)
  }
}

async function save(draft: ProfileDraft): Promise<void> {
  if (pending.value || !profile.value) return
  const token = getBookingAuthContext().getAccessToken()
  if (!token || !sameBookingAccountToken(owner, token)) return void load()
  const request = ++revision
  pending.value = true
  error.value = ''
  try {
    await saveProfile(token, draft)
    if (!current(request)) return
    leaveAccountPage('mine')
    uni.showToast({ title: '资料已保存', icon: 'success' })
  } catch (reason) {
    failed(request, reason)
  }
}

onShow(() => {
  // 从系统相册回来时保留未保存的编辑，切换登录账号时重新读取。
  if (!sameBookingAccountToken(owner, getBookingAuthContext().getAccessToken())) void load()
})
onUnload(() => { revision++ })
</script>

<template>
  <ProfileEditor
    :profile="profile"
    :pending="pending"
    :error="error"
    @edit="error = ''"
    @back="leaveAccountPage('mine')"
    @retry="load"
    @save="save"
  />
</template>
