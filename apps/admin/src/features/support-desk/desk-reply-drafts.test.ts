import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupportMessage } from './support-desk-api'

describe('工作台的回复草稿', () => {
  afterEach(() => {
    sessionStorage.clear()
    vi.resetModules()
  })

  it('同一次登录刷新后可恢复原稿，重发沿用未确认回执的请求编号', async () => {
    const { tokenStore, DESK_DRAFT_STORAGE_KEY } = await import('@/core/auth/token-store')
    const { openReplyDraft } = await import('./desk-reply-drafts')
    tokenStore.set('first-token', 3600)
    const first = openReplyDraft('platform', 'chat-1')
    first.draft.value = '已为您核对订单'
    const pending = vi.fn().mockRejectedValue(new Error('连接中断'))
    await expect(first.submit(pending)).rejects.toThrow('连接中断')
    tokenStore.rotate({ accessToken: 'rotated-token', expiresInSeconds: 3600 })
    vi.resetModules()
    const { openReplyDraft: reopen } = await import('./desk-reply-drafts')
    expect(reopen('provider', 'chat-1').draft.value).toBe('')
    const restored = reopen('platform', 'chat-1')
    expect(restored.draft.value).toBe('已为您核对订单')
    const reply = vi.fn().mockResolvedValue({ messageId: 'server-message' })
    await restored.submit(reply)
    expect(reply.mock.calls).toEqual(pending.mock.calls)
    expect(sessionStorage.getItem(DESK_DRAFT_STORAGE_KEY)).toBeNull()
  })

  it('新登录会清理前一位客服的草稿，前一会话的迟到回执不能修改新登录的草稿', async () => {
    const { tokenStore, DESK_DRAFT_STORAGE_KEY } = await import('@/core/auth/token-store')
    const { openReplyDraft } = await import('./desk-reply-drafts')
    tokenStore.set('operator-a', 3600)
    const old = openReplyDraft('platform', 'chat-1')
    old.draft.value = '甲的回复'
    let resolve!: (message: SupportMessage) => void
    const request = old.submit(() => new Promise(done => { resolve = done }))
    tokenStore.set('operator-b', 3600)
    const current = openReplyDraft('platform', 'chat-1')
    expect(current.draft.value).toBe('')
    current.draft.value = '乙的回复'
    resolve({ messageId: 'old' } as SupportMessage)
    await request
    expect(current.draft.value).toBe('乙的回复')
    expect(sessionStorage.getItem(DESK_DRAFT_STORAGE_KEY)).toContain('乙的回复')
    expect(sessionStorage.getItem(DESK_DRAFT_STORAGE_KEY)).not.toContain('甲的回复')
  })
})
