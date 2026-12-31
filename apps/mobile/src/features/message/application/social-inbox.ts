import { reactive } from 'vue'

import { socialApi, socialToken, type SocialNotice } from '@/features/content/data/social-api'

export function createSocialInbox(
  onCount: (unread: number) => void,
  api: Pick<typeof socialApi, 'notifications' | 'read'> = socialApi,
  getToken: () => string | null = socialToken,
) {
  const state = reactive({
    items: [] as SocialNotice[], unread: 0, loading: false, failed: false, hasMore: false, writing: false,
  })
  let revision = 0
  let page = 0
  let owner: string | null = null

  function clear() {
    revision++
    owner = null
    page = 0
    Object.assign(state, { items: [], unread: 0, loading: false, failed: false, hasMore: false, writing: false })
    onCount(0)
  }

  async function load(reset = false) {
    if (reset || owner !== getToken()) clear()
    if (state.loading || state.writing || (page && !state.hasMore)) return
    const token = getToken()
    if (!token) return
    owner = token
    const request = ++revision
    state.loading = true
    state.failed = false
    try {
      const result = await api.notifications(token, page + 1)
      if (request !== revision || token !== getToken()) return
      const ids = new Set(state.items.map(item => item.id))
      state.items.push(...result.items.filter(row => !ids.has(row.id)))
      state.unread = result.unread
      state.hasMore = result.hasMore
      page++
      onCount(result.unread)
    } catch {
      if (request === revision && token === getToken()) state.failed = true
    } finally {
      if (request === revision) state.loading = false
    }
  }

  // 只标记本账号已加载的通知。每批回执都使用服务端未读数，避免误清并发新消息。
  async function markRead(id?: string) {
    const token = getToken()
    if (!token || token !== owner || state.writing) return
    const rows = state.items.filter(row => !row.read && (!id || row.id === id))
    if (!rows.length) return
    const request = ++revision
    state.writing = true
    state.loading = false
    try {
      for (let i = 0; i < rows.length; i += 100) {
        const batch = rows.slice(i, i + 100)
        const result = await api.read(batch.map(row => row.id), token)
        if (request !== revision || token !== getToken()) return
        batch.forEach(row => { row.read = true })
        state.unread = result.unread
        onCount(result.unread)
      }
    } finally {
      if (request === revision) state.writing = false
    }
  }

  return { state, clear, load, markRead }
}
