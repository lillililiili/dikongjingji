import { computed, inject, onBeforeUnmount, onMounted, provide, ref, watch, type InjectionKey } from 'vue'

import { hasAnyRole } from '@/core/auth/roles'
import { http } from '@/core/http'
import type { ApiClient } from '@/core/http/api-client'
import { ApiRequestError } from '@/core/http/api-error'
import { circleEnabled } from '@/core/release/external-services'

import { pendingNoticeRevision } from './refresh'

const operator = ['PLATFORM_OPERATOR'] as const
const support = ['PLATFORM_SUPPORT'] as const
const merchant = ['MERCHANT'] as const
const service = ['SERVICE_PROVIDER'] as const

const circleNotices = [
  { key: 'circleReviews', label: '飞行圈帖子待审', roles: operator, menuPath: '/content/circle', to: '/content/circle?status=PENDING' },
  { key: 'circleReports', label: '飞行圈举报待处理', roles: operator, menuPath: '/content/circle', to: '/content/circle?tab=reports&status=OPEN' },
] as const

export const OPS_NOTICES = [
  { key: 'knowledgeReviews', label: '知识待审核', roles: operator, menuPath: '/video-reviews', to: '/video-reviews?kind=KNOWLEDGE&status=PENDING' },
  { key: 'videoReviews', label: '视频待审核', roles: operator, menuPath: '/video-reviews', to: '/video-reviews?kind=VIDEO&status=PENDING' },
  { key: 'qualificationReviews', label: '入驻及身份待审核', roles: operator, menuPath: '/organization-applications', to: '/organization-applications' },
  { key: 'merchantProfileReviews', label: '商家资料待审核', roles: operator, menuPath: '/merchant-profiles', to: '/merchant-profiles?status=SUBMITTED' },
  { key: 'providerProfileReviews', label: '服务商资料待审核', roles: operator, menuPath: '/provider-profiles', to: '/provider-profiles?status=PENDING' },
  { key: 'pendingFeedback', label: '举报与反馈待处理', roles: support, menuPath: '/feedback', to: '/feedback?handleStatus=PENDING' },
  { key: 'refundFailedOrders', label: '退款异常订单', roles: [...operator, ...support], menuPath: '/lookup/orders', to: '/lookup/orders?status=REFUND_FAILED' },
] as const

export const PROVIDER_NOTICES = [
  { key: 'mallOrdersToShip', label: '商城待发货', roles: merchant, menuPath: '/workbench/mall-orders', to: '/workbench/mall-orders?tab=TO_SHIP' },
  { key: 'mallOrdersToPickup', label: '商城待自提', roles: merchant, menuPath: '/workbench/mall-orders', to: '/workbench/mall-orders?tab=TO_PICKUP' },
  { key: 'aftersalesPendingReview', label: '售后待审核', roles: merchant, menuPath: '/workbench/aftersales', to: '/workbench/aftersales?tab=PENDING_REVIEW' },
  { key: 'aftersalesReturnShipped', label: '退货待收货', roles: merchant, menuPath: '/workbench/aftersales', to: '/workbench/aftersales?tab=RETURN_SHIPPED' },
  { key: 'mallInquiriesToQuote', label: '采购询价待报价', roles: merchant, menuPath: '/workbench/mall-inquiries', to: '/workbench/mall-inquiries' },
  { key: 'rentalOrdersToHandover', label: '租赁待交接', roles: merchant, menuPath: '/workbench/rental-orders', to: '/workbench/rental-orders?status=AWAITING_HANDOVER' },
  { key: 'rentalPickupRequests', label: '上门预约待确认', roles: merchant, menuPath: '/workbench/rental-orders', to: '/workbench/rental-orders?returnTask=REQUESTED' },
  { key: 'rentalUpcoming', label: '租赁即将到期', roles: merchant, menuPath: '/workbench/rental-orders', to: '/workbench/rental-orders?returnTask=UPCOMING' },
  { key: 'rentalCollectToday', label: '今日待取回', roles: merchant, menuPath: '/workbench/rental-orders', to: '/workbench/rental-orders?returnTask=COLLECT' },
  { key: 'rentalStoreToday', label: '今日待到店归还', roles: merchant, menuPath: '/workbench/rental-orders', to: '/workbench/rental-orders?returnTask=STORE' },
  { key: 'rentalOverdue', label: '租赁已过归还日', roles: merchant, menuPath: '/workbench/rental-orders', to: '/workbench/rental-orders?returnTask=OVERDUE' },
  { key: 'rentalInquiriesToQuote', label: '租赁询价待报价', roles: merchant, menuPath: '/workbench/rental-inquiries', to: '/workbench/rental-inquiries?status=PENDING' },
  { key: 'inspectionAwaitingPlan', label: '巡检待出方案', roles: service, menuPath: '/workbench/inspection', to: '/workbench/inspection?stage=AWAITING_PLAN' },
  { key: 'inspectionInProgressTodo', label: '巡检履约待处理', roles: service, menuPath: '/workbench/inspection', to: '/workbench/inspection?stage=IN_PROGRESS' },
  { key: 'serviceOrdersAwaitingPlan', label: '服务订单待出方案', roles: service, menuPath: '/workbench/service-orders', to: '/workbench/service-orders?status=AWAITING_PLAN' },
  { key: 'serviceOrdersAwaitingStart', label: '服务订单待开工', roles: service, menuPath: '/workbench/service-orders', to: '/workbench/service-orders?status=AWAITING_START' },
  { key: 'serviceOrdersRework', label: '服务订单待整改', roles: service, menuPath: '/workbench/service-orders', to: '/workbench/service-orders?status=REWORK' },
  { key: 'demandsToQuote', label: '受邀需求待报价', roles: service, menuPath: '/workbench/demands', to: '/workbench/demands' },
] as const

export type OpsPendingKey = (typeof OPS_NOTICES)[number]['key']
export type ProviderPendingKey = (typeof PROVIDER_NOTICES)[number]['key']
export type PendingNoticeKey = OpsPendingKey | ProviderPendingKey | (typeof circleNotices)[number]['key']
export type OpsPendingCounts = Record<OpsPendingKey, number>
export type ProviderPendingCounts = Record<ProviderPendingKey, number>
export type PendingCounts = Partial<Record<PendingNoticeKey, number>>

export interface PendingNoticeDefinition {
  key: PendingNoticeKey
  label: string
  roles: readonly string[]
  menuPath: string
  to: string
}

export interface PendingNoticeRow extends PendingNoticeDefinition {
  count: number
}

export interface PendingNoticeIncrease extends PendingNoticeRow {
  delta: number
}

export interface PendingNoticesOptions {
  client?: ApiClient
  onIncreased?: (items: PendingNoticeIncrease[]) => void
}

function resolveScope(accountRoles: readonly string[]): {
  endpoint: string | null
  definitions: readonly PendingNoticeDefinition[]
} {
  if (hasAnyRole(accountRoles, ['PLATFORM_OPERATOR', 'PLATFORM_SUPPORT'])) {
    return {
      endpoint: '/api/v1/ops/dashboard/pending',
      definitions: OPS_NOTICES.filter(item => hasAnyRole(accountRoles, item.roles)),
    }
  }
  if (hasAnyRole(accountRoles, [...merchant, ...service])) {
    return {
      endpoint: '/api/v1/provider/workbench/pending',
      definitions: PROVIDER_NOTICES.filter(item => hasAnyRole(accountRoles, item.roles)),
    }
  }
  return { endpoint: null, definitions: [] }
}

export function usePendingNotices(
  roles: () => readonly string[],
  clientOrOptions: ApiClient | PendingNoticesOptions = http,
) {
  const options: PendingNoticesOptions = 'get' in clientOrOptions
    ? { client: clientOrOptions }
    : clientOrOptions
  const client = options.client ?? http

  const scope = computed(() => resolveScope(roles()))
  const allowed = computed(() => scope.value.definitions)
  const counts = ref<PendingCounts>()
  const circleRows = ref<PendingNoticeRow[]>([])
  const circleUnavailable = ref(false)
  const canReview = computed(() => circleEnabled && hasAnyRole(roles(), operator))
  const loading = ref(false)
  const failed = ref(false)

  const allItems = computed<PendingNoticeRow[]>(() => [
    ...allowed.value.map(item => ({ ...item, count: counts.value?.[item.key] ?? 0 })),
    ...(canReview.value ? circleRows.value : []),
  ])
  const rows = computed<PendingNoticeRow[]>(() => allItems.value.filter(item => item.count > 0))
  const total = computed(() => rows.value.reduce((sum, row) => sum + row.count, 0))
  const menuCounts = computed<Record<string, number>>(() => {
    const map: Record<string, number> = {}
    for (const row of rows.value) {
      map[row.menuPath] = (map[row.menuPath] ?? 0) + row.count
    }
    return map
  })

  let active: AbortController | undefined
  let timeout: number | undefined
  let poll: number | undefined
  let baselineSeen = false

  function stop() {
    window.clearTimeout(poll)
    window.clearTimeout(timeout)
    active?.abort()
    active = undefined
    loading.value = false
  }

  // 运营小铃铛只读取两个数量，不预取投稿和举报证据。圈内统计失败时仍显示原有待办。
  async function refreshCircle(request: AbortController) {
    try {
      const data = await client.get<PendingCounts>('/api/v1/ops/content/circle/pending', {}, request.signal)
      if (active !== request || !canReview.value) return
      const next = circleNotices.map(item => {
        const count = data[item.key]
        if (count == null || !Number.isSafeInteger(count) || count < 0) throw new Error('圈内待办数据不完整')
        return { ...item, count }
      })
      const previous = circleRows.value
      circleRows.value = next
      circleUnavailable.value = false
      if (previous.length && options.onIncreased) {
        const added = next.map((item, index) => ({ ...item, delta: item.count - previous[index]!.count }))
          .filter(item => item.delta > 0)
        if (added.length) options.onIncreased(added)
      }
    } catch {
      if (active !== request) return
      circleRows.value = []
      circleUnavailable.value = true
    }
  }

  // 处理成功时替换可能尚在路上的旧请求，刷新失败保留最近一次有效的统计。
  async function refresh() {
    stop()
    const endpoint = scope.value.endpoint
    if (!endpoint || !allowed.value.length || document.hidden) return
    const request = new AbortController()
    active = request
    loading.value = true
    timeout = window.setTimeout(() => request.abort(), 10_000)
    try {
      const data = await client.get<PendingCounts>(endpoint, {}, request.signal)
      if (active !== request) return
      if (!allowed.value.every(({ key }) => Number.isSafeInteger(data?.[key]) && (data[key] as number) >= 0)) {
        throw new Error('待办数据不完整')
      }
      const previous = counts.value
      counts.value = data
      failed.value = false

      if (baselineSeen && previous && options.onIncreased) {
        const increased: PendingNoticeIncrease[] = []
        for (const item of allowed.value) {
          const prevCount = previous[item.key] ?? 0
          const nextCount = data[item.key] ?? 0
          if (nextCount > prevCount) {
            increased.push({ ...item, count: nextCount, delta: nextCount - prevCount })
          }
        }
        if (increased.length > 0) {
          options.onIncreased(increased)
        }
      }
      baselineSeen = true
      if (canReview.value) await refreshCircle(request)
    } catch (error) {
      if (active !== request) return
      if (error instanceof ApiRequestError && [401, 403].includes(error.status)) {
        counts.value = undefined
        circleRows.value = []
        circleUnavailable.value = false
        baselineSeen = false
      }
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
  watch([() => scope.value.endpoint, canReview], () => {
    counts.value = undefined
    circleRows.value = []
    circleUnavailable.value = false
    failed.value = false
    baselineSeen = false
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
  return { allItems, rows, total, menuCounts, loading, failed, counts, circleUnavailable, refresh }
}

export type PendingNoticesContext = ReturnType<typeof usePendingNotices>

const pendingNoticesKey: InjectionKey<PendingNoticesContext> = Symbol('pendingNotices')

export function providePendingNotices(
  roles: () => readonly string[],
  options?: PendingNoticesOptions,
): PendingNoticesContext {
  const state = usePendingNotices(roles, options)
  provide(pendingNoticesKey, state)
  return state
}

export function useInjectedPendingNotices(): PendingNoticesContext | null {
  return inject(pendingNoticesKey, null)
}
