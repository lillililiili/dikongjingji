import { flushPromises, mount } from '@vue/test-utils'
import { onMounted, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { http } from '@/core/http'
import { receptionKey } from '@/features/support-desk/reception-presence'
import type { DeskConversation, DeskConversationPage } from '@/features/support-desk/support-desk-api'
import PlatformConversationListPage from './PlatformConversationListPage.vue'

vi.mock('@/core/http', () => ({ http: { get: vi.fn() } }))
vi.mock('@/features/support-desk/use-desk-realtime', () => ({
  provideDeskRealtime: (_api: unknown, sync: () => Promise<void>) => {
    onMounted(() => { void sync().catch(() => {}) })
    return { state: ref('online') }
  },
}))

const row: DeskConversation = {
  conversationId: 'c-1', counterpartKind: 'PLATFORM', customer: { name: '小雨' }, unreadCount: 2,
  createdAt: '2026-12-10T09:00:00Z',
  lastMessage: { senderSide: 'CUSTOMER', kind: 'TEXT', preview: '请问怎么预约？', sentAt: '2026-12-10T09:05:00Z' },
}
const result: DeskConversationPage = { page: 1, size: 20, items: [row], total: 1, hasMore: false, unreadCount: 8 }

async function open(path = '/support/conversations', supervisor = false) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/support/conversations', component: PlatformConversationListPage }],
  })
  await router.push(path)
  const wrapper = mount(PlatformConversationListPage, {
    global: {
      plugins: [router],
      provide: {
        [receptionKey as symbol]: { eligible: ref(!supervisor), supervisor: ref(supervisor), busy: ref(false), error: ref(''),
          status: ref({ accepting: false, operatorId: 's1', heartbeatSeconds: 10 }), setAccepting: vi.fn(), refresh: vi.fn() },
      },
      stubs: {
        ElPagination: true,
        ConversationThread: {
          props: ['conversationId'], emits: ['back'],
          template: '<button data-test="back" @click="$emit(\'back\')">{{ conversationId }}</button>',
        },
      },
    },
  })
  await flushPromises()
  return { router, wrapper }
}

afterEach(() => vi.mocked(http.get).mockReset())

describe('平台客服工作台', () => {
  it('从待回复队列进入、明确选择才开会话，返回保留筛选与其他路由参数', async () => {
    vi.mocked(http.get).mockResolvedValue(result)
    const { router, wrapper } = await open('/support/conversations?queue=AWAITING_REPLY&from=dashboard')
    expect(http.get).toHaveBeenCalledWith('/api/v1/platform/support/conversations', expect.objectContaining({ queue: 'AWAITING_REPLY' }))
    expect(wrapper.find('[data-test=back]').exists()).toBe(false)
    expect(wrapper.get('[data-testid=queue-count]').text()).toBe('1 个会话')
    expect(wrapper.get('[data-testid=inbox-unread]').text()).toContain('8 条')
    await wrapper.get('[data-conversation-id="c-1"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toMatchObject({ queue: 'AWAITING_REPLY', from: 'dashboard', conversationId: 'c-1' })
    expect(wrapper.get('[data-test=back]').text()).toBe('c-1')
    await wrapper.get('[data-test=back]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ queue: 'AWAITING_REPLY', from: 'dashboard' })
    await wrapper.get('[data-queue=UNREAD]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.queue).toBe('UNREAD')
    expect(http.get).toHaveBeenLastCalledWith('/api/v1/platform/support/conversations', expect.objectContaining({ queue: 'UNREAD', page: 1 }))
    wrapper.unmount()
  })

  it('按显示名搜索和服务端排序，空结果给出对应反馈', async () => {
    vi.mocked(http.get).mockResolvedValueOnce(result).mockResolvedValue({ ...result, total: 0, items: [] })
    const { wrapper } = await open()
    await wrapper.get('[data-testid=queue-search]').setValue('  其他客户  ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith('/api/v1/platform/support/conversations', {
      queue: 'ALL', scope: 'MINE', sort: 'UNREAD_FIRST', keyword: '其他客户', page: 1, size: 20,
    })
    expect(wrapper.text()).toContain('没有找到匹配的客户')
    expect(wrapper.find('[data-conversation-id]').exists()).toBe(false)
    await wrapper.get('[data-testid=queue-sort]').setValue('LATEST')
    await flushPromises()
    expect(http.get).toHaveBeenLastCalledWith('/api/v1/platform/support/conversations', expect.objectContaining({
      queue: 'ALL', sort: 'LATEST', keyword: '其他客户',
    }))
    wrapper.unmount()
  })

  it('客服只看我的接待和待接入，排队摘要不会请求聊天记录；主管可切到全部', async () => {
    vi.mocked(http.get).mockResolvedValue(result)
    const { wrapper } = await open('/support/conversations?scope=ALL')
    expect(wrapper.find('[data-scope=ALL]').exists()).toBe(false)
    expect(wrapper.get('[data-scope=MINE]').attributes('aria-pressed')).toBe('true')
    await wrapper.get('[data-scope=WAITING]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-conversation-id="c-1"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid=reception-readonly]').text()).toContain('等待系统分配')
    expect(wrapper.find('[data-test=back]').exists()).toBe(false)
    wrapper.unmount()
    const manager = await open('/support/conversations?scope=ALL', true)
    expect(manager.wrapper.get('[data-scope=ALL]').attributes('aria-pressed')).toBe('true')
    expect(manager.wrapper.find('[data-testid=reception-toggle]').exists()).toBe(false)
    manager.wrapper.unmount()
  })

  it('加载失败时可重试，未获得有效响应前不显示计数', async () => {
    vi.mocked(http.get).mockRejectedValueOnce(new Error('连接中断')).mockResolvedValueOnce(result)
    const { wrapper } = await open()
    expect(wrapper.find('[data-testid=inbox-unread]').exists()).toBe(false)
    await wrapper.get('[role=alert] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
    expect(wrapper.find('[data-conversation-id="c-1"]').exists()).toBe(true)
    wrapper.unmount()
  })
})
