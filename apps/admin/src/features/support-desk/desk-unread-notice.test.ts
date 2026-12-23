import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ApiClient } from '@/core/http/api-client'

import { provideDeskNotice, resolveDeskNoticeTarget, useDeskNotice } from './desk-unread-notice'
import { createSupportDeskApi } from './support-desk-api'
import { provideDeskRealtime } from './use-desk-realtime'

class MockSocket {
  static OPEN = 1
  static all: MockSocket[] = []
  readyState = MockSocket.OPEN
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  constructor(readonly url: string) {
    MockSocket.all.push(this)
  }
  send() {}
  emit(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
  close() {
    this.readyState = 3
  }
}

describe('顶栏全局未读消息提醒', () => {
  beforeEach(() => {
    MockSocket.all = []
    vi.stubGlobal('WebSocket', MockSocket)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('按登录角色匹配消息入口与查询范围', () => {
    expect(resolveDeskNoticeTarget(['PROVIDER_OPERATOR', 'MERCHANT', 'SERVICE_PROVIDER'])).toEqual({
      side: 'provider',
      path: '/workbench/conversations',
      label: '客户咨询',
    })
    expect(resolveDeskNoticeTarget(['PLATFORM_SUPPORT'])).toEqual({
      side: 'platform',
      path: '/support/conversations',
      label: '在线客服',
      scope: 'MINE',
    })
    expect(resolveDeskNoticeTarget(['PLATFORM_OPERATOR'])).toEqual({
      side: 'platform',
      path: '/support/conversations',
      label: '在线客服',
      scope: 'ALL',
    })
    expect(resolveDeskNoticeTarget(['LIVE_HOST'])).toBeNull()
  })

  it('切到待接入时保持我的接待未读数，回到我的接待复用列表统计', async () => {
    const scope = ref('MINE')
    const get = vi.fn(async () => ({ unreadCount: 7 }))
    const client = { get, post: vi.fn(async () => ({ ticket: 'test' })) } as unknown as ApiClient
    const wrapper = mount(defineComponent({
      setup() {
        const desk = provideDeskNotice(() => ['PLATFORM_SUPPORT'], () => '/support/conversations', client, () => scope.value)
        desk.setUnread(3)
        return { count: desk.unreadCount }
      },
      template: '<span>{{ count }}</span>',
    }))
    await flushPromises()
    expect(wrapper.text()).toBe('3')
    expect(get).not.toHaveBeenCalled()
    scope.value = 'WAITING'
    await flushPromises()
    expect(wrapper.text()).toBe('7')
    expect(get).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ scope: 'MINE' }))
    scope.value = 'MINE'
    await flushPromises()
    expect(get).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('在非会话页登录后自动同步未读红点数字（超过 99 显示 99+），并与会话页共享同一条 WebSocket', async () => {
    let serverUnread = 4
    const client = {
      get: vi.fn(async () => ({
        page: 1,
        size: 1,
        total: 2,
        hasMore: true,
        unreadCount: serverUnread,
        items: [],
      })),
      post: vi.fn(async () => ({ ticket: 't-provider', expiresInSeconds: 60 })),
    } as unknown as ApiClient

    const currentPath = ref('/')
    const showInboxChild = ref(false)

    const InboxChild = defineComponent({
      setup() {
        const notice = useDeskNotice()
        const api = createSupportDeskApi(client, 'provider')
        provideDeskRealtime(api, async () => {
          notice?.setUnread(120)
        }, () => true)
        return {}
      },
      template: '<div />',
    })

    let badge = () => ''
    const Root = defineComponent({
      components: { InboxChild },
      setup() {
        const notice = provideDeskNotice(() => ['PROVIDER_OPERATOR', 'MERCHANT', 'SERVICE_PROVIDER'], () => currentPath.value, client)
        badge = () => notice.badgeText.value
        return { showInboxChild }
      },
      template: '<div><InboxChild v-if="showInboxChild" /></div>',
    })

    const wrapper = mount(Root)
    await flushPromises()
    expect(MockSocket.all).toHaveLength(1)
    expect(badge()).toBe('4')

    // 客户新发来一条消息，WebSocket 推送 changed，顶栏红点实时更新为 5
    serverUnread = 5
    MockSocket.all[0]!.emit({ type: 'ready' })
    await flushPromises()
    serverUnread = 6
    MockSocket.all[0]!.emit({ type: 'changed', conversationId: 'c-1', reason: 'message' })
    await flushPromises()
    expect(badge()).toBe('6')

    // 进入客户咨询页：子页面复用同一条 WebSocket 连接，不额外新建第二条
    currentPath.value = '/workbench/conversations'
    showInboxChild.value = true
    await flushPromises()
    expect(MockSocket.all).toHaveLength(1)
    expect(badge()).toBe('99+')

    wrapper.unmount()
  })
})
