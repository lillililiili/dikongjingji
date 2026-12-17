import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { hasAnyRole } from '@/core/auth/roles'
import { http } from '@/core/http'
import type { ApiClient } from '@/core/http/api-client'
import { ApiRequestError } from '@/core/http/api-error'

import { pendingNoticeRevision } from './refresh'

const operator = ['PLATFORM_OPERATOR']
const support = ['PLATFORM_SUPPORT']
const notices = [
  { key: 'knowledgeReviews', label: '知识待审核', roles: operator, to: '/video-reviews?kind=KNOWLEDGE&status=PENDING' },
  { key: 'videoReviews', label: '视频待审核', roles: operator, to: '/video-reviews?kind=VIDEO&status=PENDING' },
  { key: 'qualificationReviews', label: '机构资质待审核', roles: operator, to: '/organizations?qualificationStatus=SUBMITTED' },
  { key: 'merchantProfileReviews', label: '商家资料待审核', roles: operator, to: '/merchant-profiles?status=SUBMITTED' },
  { key: 'providerProfileReviews', label: '服务商资料待审核', roles: operator, to: '/provider-profiles?status=PENDING' },
  { key: 'pendingFeedback', label: '举报与反馈待处理', roles: support, to: '/feedback?handleStatus=PENDING' },
  { key: 'refundFailedOrders', label: '退款异常订单', roles: [...operator, ...support], to: '/lookup/orders?status=REFUND_FAILED' },
] as const

export type PendingCounts = Record<(typeof notices)[number]['key'], number>

export function usePendingNotices(roles: () => readonly string[], client: ApiClient = http) {
  const allowed = computed(() => notices.filter(item => hasAnyRole(roles(), item.roles)))
  const counts = ref<PendingCounts>()
  const loading = ref(false)
  const failed = ref(false)
  const rows = computed(() => allowed.value
    .map(item => ({ ...item, count: counts.value?.[item.key] ?? 0 }))
    .filter(item => item.count > 0))
  const total = computed(() => rows.value.reduce((sum, row) => sum + row.count, 0))

  let active: AbortController | undefined
  let timeout: number | undefined
  let poll: number | undefined

  function stop() {
    window.clearTimeout(poll)
    window.clearTimeout(timeout)
    active?.abort()
    active = undefined
    loading.value = false
  }

  // 处理成功时替换可能尚在路上的旧请求，刷新失败保留最近一次有效的统计。
  async function refresh() {
    stop()
    if (!allowed.value.length || document.hidden) return
    const request = new AbortController()
    active = request
    loading.value = true
    timeout = window.setTimeout(() => request.abort(), 10_000)
    try {
      const data = await client.get<PendingCounts>('/api/v1/ops/dashboard/pending', {}, request.signal)
      if (active !== request) return
      if (!allowed.value.every(({ key }) => Number.isSafeInteger(data?.[key]) && data[key] >= 0)) {
        throw new Error('待办数据不完整')
      }
      counts.value = data
      failed.value = false
    } catch (error) {
      if (active !== request) return
      if (error instanceof ApiRequestError && [401, 403].includes(error.status)) counts.value = undefined
      failed.value = true
    } finally {
      if (active === request) {
        window.clearTimeout(timeout)
        active = undefined
        loading.value = false
        poll = window.setTimeout(refresh, 15_000)
      }
    }
  }

  function resume() {
    if (!active) void refresh()
  }

  watch(pendingNoticeRevision, refresh)
  watch(allowed, () => {
    counts.value = undefined
    failed.value = false
    void refresh()
  })
  onMounted(() => {
    if (!allowed.value.length) return
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', resume)
    void refresh()
  })
  onBeforeUnmount(() => {
    stop()
    document.removeEventListener('visibilitychange', refresh)
    window.removeEventListener('focus', resume)
  })
  return { rows, total, loading, failed, counts, refresh }
}
