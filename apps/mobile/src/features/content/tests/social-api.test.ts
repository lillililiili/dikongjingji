import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { useRootTabBadgeStore } from '@/app-shell/state/root-tab-badges'
import { createSocialInbox } from '@/features/message/application/social-inbox'
import { commentKey } from '../application/social'
import { createSocialApi, type SocialNotice } from '../data/social-api'
import { buildPersonalAuthorUrl, parseContentArticleTarget } from '../navigation/content-routes'
import { CITY, articleCard } from './content-fixtures'

const target = { articleId: articleCard().articleId, cityCode: CITY }

describe('个人作者与图文互动请求', () => {
  it('公开资料按作品解析，不用显示名或账号作跳转参数', async () => {
    expect(buildPersonalAuthorUrl(target.articleId, CITY)).toBe('/pages/content/author?articleId=' + target.articleId + '&cityCode=' + CITY)
    expect(parseContentArticleTarget(target)).toEqual(target)
    const request = vi.fn()
    const api = createSocialApi(request)
    await api.author(target, 2, null)
    expect(request.mock.calls[0][0]).toEqual({
      method: 'GET', url: '/api/v1/content/social/author?articleId=' + target.articleId + '&cityCode=' + CITY + '&page=2',
      headers: undefined,
    })
    await api.follow(target, true, 'token')
    await api.follow(target, false, 'token')
    expect(request.mock.calls.slice(1).map(([q]) => q.data)).toEqual([
      { ...target, following: true }, { ...target, following: false },
    ])
    expect(request.mock.calls[1][0].headers).toEqual({ Authorization: 'Bearer token' })
  })

  it('按每页最多一百个不同作品查统计，保持分组和登录态', async () => {
    const request = vi.fn().mockResolvedValueOnce({ items: { q0: { hidden: true } } })
      .mockResolvedValueOnce({ items: { q100: { hidden: false } } })
    const ids = Array.from({ length: 101 }, (_, i) => 'q' + i)
    const result = await createSocialApi(request).stats(CITY, [...ids, 'q0'], 'token')
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1][0]).toEqual({ method: 'GET', url: '/api/v1/content/social/stats?cityCode=' + CITY + '&ids=q100',
      headers: { Authorization: 'Bearer token' } })
    expect(result).toEqual({ q0: { hidden: true }, q100: { hidden: false } })
  })

  it('相同回复重发复用一个键，换对象、改内容、成功后重新发送分别换键', () => {
    let seq = 0
    const draft = commentKey(() => String(++seq))
    expect(draft.forDraft('收到', 'a')).toBe('1')
    expect(draft.forDraft('收到', 'a')).toBe('1')
    expect(draft.forDraft('收到', 'b')).toBe('2')
    expect(draft.forDraft('收到，谢谢', 'b')).toBe('3')
    draft.clear()
    expect(draft.forDraft('收到，谢谢', 'b')).toBe('4')
  })

  it('回复、赞评、举报评论、举报作品和个人屏蔽分别提交目标', async () => {
    const request = vi.fn()
    const api = createSocialApi(request)
    await api.reply(target, '收到', 'k', 't', 'c')
    await api.react(target, 'c', false, 't')
    await api.report(target, 'ABUSE', 't', 'c')
    await api.report(target, 'OTHER', 't')
    await api.hide(target, true, 't')
    expect(request.mock.calls.map(([q]) => [q.url.split('/').pop(), q.data])).toEqual([
      ['comments', { ...target, text: '收到', key: 'k', parentId: 'c' }],
      ['reaction', { ...target, commentId: 'c', liked: false }],
      ['report', { ...target, commentId: 'c', reason: 'ABUSE' }],
      ['report', { ...target, reason: 'OTHER' }],
      ['hide', { ...target, hidden: true }],
    ])
  })
})

const notice = (id: string, read = false): SocialNotice => ({
  id, read, ...target, kind: 'KNOWLEDGE', title: '互动', body: '测试', createdAt: '2026-12-30T01:00:00Z',
})

describe('互动通知已读与未读角标', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('合并两类角标，处理互动通知时保留原消息，登出同时清空', () => {
    const badges = useRootTabBadgeStore()
    badges.setNoticeUnread(5)
    badges.setInteractionUnread(8)
    expect(badges.messageUnread).toBe(13)
    badges.setNoticeUnread(1)
    expect(badges.messageUnread).toBe(9)
    badges.setMessageUnread(0)
    expect(badges.messageUnread).toBe(0)
  })

  it('只标记加载过的未读项，单条和批量使用服务端未读数，分批失败保留可重试项', async () => {
    const items = [notice('old', true), ...Array.from({ length: 102 }, (_, i) => notice(String(i)))]
    const api = {
      notifications: vi.fn().mockResolvedValue({ items, unread: 103, hasMore: true }),
      read: vi.fn().mockResolvedValueOnce({ unread: 102 }).mockResolvedValueOnce({ unread: 2 })
        .mockRejectedValueOnce(new Error('网络异常')).mockResolvedValueOnce({ unread: 1 }),
    }
    const changes = vi.fn()
    const inbox = createSocialInbox(changes, api, () => 'token')
    await inbox.load(true)
    await inbox.markRead('unknown')
    expect(api.read).not.toHaveBeenCalled()
    await inbox.markRead('0')
    expect(api.read).toHaveBeenNthCalledWith(1, ['0'], 'token')
    await expect(inbox.markRead()).rejects.toThrow('网络异常')
    expect(api.read.mock.calls[1][0]).toHaveLength(100)
    expect(inbox.state.unread).toBe(2)
    expect(inbox.state.writing).toBe(false)
    await inbox.markRead()
    expect(api.read).toHaveBeenLastCalledWith(['101'], 'token')
    expect(changes).toHaveBeenLastCalledWith(1)
    expect(inbox.state.items.every(row => row.read)).toBe(true)
  })

  it('切换账号丢弃原请求及迟到的已读回执', async () => {
    let token = 'a'
    const api = {
      notifications: vi.fn().mockResolvedValue({ items: [notice('one')], unread: 1, hasMore: false }),
      read: vi.fn().mockResolvedValue({ unread: 0 }),
    }
    const inbox = createSocialInbox(vi.fn(), api, () => token)
    const first = inbox.load(true)
    token = 'b'
    await first
    expect(inbox.state.items).toEqual([])
    await inbox.load(true)
    const update = inbox.markRead('one')
    token = 'c'
    await update
    expect(inbox.state.items[0].read).toBe(false)
    await inbox.markRead('one')
    expect(api.read).toHaveBeenCalledTimes(1)
  })
})
