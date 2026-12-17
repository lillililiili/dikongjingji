import { ref } from 'vue'

import { sameBookingRequestOwner } from '@/features/inspection/application/service-flow/booking-auth-context'
import { ApiRequestError } from '@/shared/http/public-api-request'

import type { KnowledgeEngagement, KnowledgeEngagementApi } from '../data/knowledge-engagement-api'

const READ_DELAY_MS = 8_000

function unauthorized(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.status === 401 || error.code === 'COMMON_UNAUTHORIZED')
}

function missing(error: unknown): boolean {
  return error instanceof ApiRequestError
    && (error.status === 404 || error.status === 400 || error.code === 'CONTENT_NOT_FOUND')
}

// One instance per article and city. Hiding the page invalidates all pending results.
export function createKnowledgeEngagement(options: {
  api: KnowledgeEngagementApi
  getAccessToken: () => string | null
  login: () => void
  notify: (message: string) => void
  onMissing?: () => void
}) {
  const stats = ref<KnowledgeEngagement | null>(null)
  const saving = ref(false)
  const errorText = ref('')
  let visible = false
  let generation = 0
  let owner: string | null = null
  let needsLogin = false
  let recordedFor: string | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  function invalidate(): void {
    generation++
    clearTimeout(timer)
    saving.value = false
  }

  function current(version: number): boolean {
    if (!visible || version !== generation) return false
    const token = options.getAccessToken()
    if (owner === token || sameBookingRequestOwner(owner, token)) return true
    void refresh()
    return false
  }

  function reportMissing(): void {
    stats.value = null
    errorText.value = ''
    options.onMissing?.()
  }

  async function recordRead(version: number, token: string): Promise<void> {
    if (!current(version)) return
    try {
      const result = await options.api.read(token)
      if (!current(version) || !stats.value) return
      recordedFor = token
      // A like may have changed while the read was in flight.
      stats.value.readerCount = result.readerCount
    } catch (error) {
      if (!current(version)) return
      if (unauthorized(error)) void refresh(true)
      else if (missing(error)) reportMissing()
      else errorText.value = '阅读记录未同步'
    }
  }

  async function refresh(anonymous = false): Promise<void> {
    if (!visible) return
    invalidate()
    const version = generation
    const startedAt = Date.now()
    const previousOwner = owner
    owner = options.getAccessToken()
    needsLogin = anonymous
    const token = anonymous ? null : owner
    if (stats.value && (!token || !sameBookingRequestOwner(previousOwner, token))) {
      stats.value = { ...stats.value, liked: false }
    }
    errorText.value = ''
    try {
      const result = await options.api.load(token)
      if (!current(version) || saving.value) return
      stats.value = result
      if (token && !sameBookingRequestOwner(token, recordedFor)) {
        const remaining = Math.max(0, READ_DELAY_MS - (Date.now() - startedAt))
        timer = setTimeout(() => void recordRead(version, token), remaining)
      }
    } catch (error) {
      if (!current(version)) return
      if (token && unauthorized(error)) return refresh(true)
      if (missing(error)) {
        reportMissing()
        return
      }
      errorText.value = '互动信息加载失败'
    }
  }

  function setVisible(next: boolean): void {
    if (visible === next) return
    visible = next
    if (visible) void refresh()
    else invalidate()
  }

  async function toggleLike(): Promise<void> {
    if (!visible || saving.value || !stats.value) return
    const token = options.getAccessToken()
    if (!token) return options.login()
    const version = generation
    if (!current(version)) return
    if (needsLogin) return options.login()
    saving.value = true
    try {
      const result = await options.api.setLiked(!stats.value.liked, token)
      if (!current(version) || !stats.value) return
      stats.value.liked = result.liked
      stats.value.likeCount = result.likeCount
    } catch (error) {
      if (!visible || version !== generation) return
      if (unauthorized(error) && !options.getAccessToken()) return options.login()
      if (!current(version)) return
      if (unauthorized(error)) return options.login()
      if (missing(error)) {
        reportMissing()
        return
      }
      options.notify('操作失败，请重试')
    } finally {
      if (version === generation) saving.value = false
    }
  }

  return { stats, saving, errorText, setVisible, refresh, toggleLike }
}
