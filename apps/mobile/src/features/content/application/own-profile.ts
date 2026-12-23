import { onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { getBookingAuthContext, sameBookingAccountToken } from '@/features/inspection/application/service-flow/booking-auth-context'
import { readProfile, type UserProfile } from '../data/profile-api'

export function openProfileEditor(): void {
  uni.navigateTo({ url: '/pages/content/profile' })
}

// 仅保留当前页面的资料，返回或切换账号时以服务器为准。
export function useOwnProfile(changed?: () => void) {
  const profile = ref<UserProfile | null>(null)
  let owner: string | null = null
  let revision = 0
  onShow(async () => {
    const current = ++revision
    const auth = getBookingAuthContext()
    const token = auth.getAccessToken()
    if (!sameBookingAccountToken(owner, token)) profile.value = null
    owner = token
    if (!token) return
    try {
      const result = await readProfile(token)
      if (revision !== current || !sameBookingAccountToken(token, auth.getAccessToken())) return
      profile.value = result
      changed?.()
    } catch {
      // 资料临时不可用时仍能查看订单、作品或打开编辑页重试。
    }
  })
  return profile
}
