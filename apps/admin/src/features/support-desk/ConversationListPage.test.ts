import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, onMounted, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { http } from '@/core/http'

import ConversationListPage from './ConversationListPage.vue'
import { provideDeskNotice } from './desk-unread-notice'
import type { DeskConversation, DeskConversationPage } from './support-desk-api'
import { supportDeskModule } from './support-desk-module'

vi.mock('@/core/http', () => ({ http: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/features/support-desk/use-desk-realtime', () => ({
  provideDeskRealtime: (_api: unknown, sync: () => Promise<void>) => {
    onMounted(() => {
      void sync().catch(() => {})
    })
    return { state: ref('online'), refresh: sync }
  },
}))

const rows: DeskConversation[] = [
  {
    conversationId: 'c-merchant',
    counterpartKind: 'MERCHANT',
    customer: { name: '商城客户' },
    unreadCount: 0,
    createdAt: '2026-12-09T07:40:00Z',
    lastMessage: { senderSide: 'COUNTERPART', kind: 'TEXT', preview: '您说', sentAt: '2026-12-15T09:30:00Z' },
  },
  {
    conversationId: 'c-provider',
    counterpartKind: 'PROVIDER',
    customer: { name: '时代的召唤' },
    unreadCount: 3,
    createdAt: '2026-12-15T01:20:00Z',
    lastMessage: { senderSide: 'CUSTOMER', kind: 'TEXT', preview: '快进场', sentAt: '2026-12-15T09:25:00Z' },
  },
]

const pageResult: DeskConversationPage = {
  page: 1,
  size: 50,
  items: rows,
  total: 2,
  hasMore: false,
  unreadCount: 3,
}

async function open(path = '/workbench/conversations') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [...supportDeskModule.routes],
  })
  await router.push(path)
  await router.isReady()

  let headerUnread = () => 0
  const Host = defineComponent({
    components: { ConversationListPage },
    setup() {
      const notice = provideDeskNotice(
        () => ['PROVIDER_OPERATOR', 'MERCHANT', 'SERVICE_PROVIDER'],
        () => router.currentRoute.value.path,
      )
      headerUnread = () => notice.unreadCount.value
      return {}
    },
    template: '<router-view />',
  })

  const wrapper = mount(Host, {
    global: {
      plugins: [router],
      stubs: {
        ElPagination: true,
        ConversationThread: {
          props: ['conversationId'],
          emits: ['back', 'read'],
          template: '<button data-test="thread-back" @click="$emit(\'back\')">{{ conversationId }}</button>',
        },
      },
    },
  })
  await flushPromises()
  return { router, wrapper, headerUnread }
}

afterEach(() => {
  vi.mocked(http.get).mockReset()
})

describe('服务商工作台 · 客户咨询双栏会话台', () => {
  it('默认按未读优先排列并把总未读同步给顶栏铃铛，支持来源、待回复、未读与搜索筛选', async () => {
    vi.mocked(http.get).mockResolvedValue(pageResult)
    const { router, wrapper, headerUnread } = await open()

    expect(wrapper.get('.page-section__title').text()).toBe('客户咨询')
    expect(wrapper.get('[data-testid="inbox-unread"]').text()).toContain('3')
    expect(headerUnread()).toBe(3)

    // 未读优先：c-provider (3 条未读) 排在时间更晚但已读的 c-merchant 前面
    const renderedIds = () => wrapper.findAll('[data-conversation-id]').map((el) => el.attributes('data-conversation-id'))
    expect(renderedIds()).toEqual(['c-provider', 'c-merchant'])

    // 切换为最近消息优先
    await wrapper.get('[data-testid="queue-sort"]').setValue('LATEST')
    expect(renderedIds()).toEqual(['c-merchant', 'c-provider'])

    // 按咨询来源筛选：找服务商
    await wrapper.get('[data-kind="PROVIDER"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.kind).toBe('PROVIDER')
    expect(renderedIds()).toEqual(['c-provider'])

    // 切回全部来源，再按队列筛选：未读
    await wrapper.get('[data-kind="ALL"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-queue="UNREAD"]').trigger('click')
    await flushPromises()
    expect(renderedIds()).toEqual(['c-provider'])

    // 关键词搜索消息内容
    await wrapper.get('[data-queue="ALL"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="queue-search"]').setValue('您说')
    expect(renderedIds()).toEqual(['c-merchant'])

    wrapper.unmount()
  })

  it('同页内嵌打开会话与返回保留筛选参数，旧详情路径自动重定向为内嵌会话', async () => {
    vi.mocked(http.get).mockResolvedValue(pageResult)
    const { router, wrapper } = await open('/workbench/conversations/c-provider')

    expect(router.currentRoute.value.path).toBe('/workbench/conversations')
    expect(router.currentRoute.value.query.conversationId).toBe('c-provider')
    expect(wrapper.get('[data-test="thread-back"]').text()).toBe('c-provider')

    await wrapper.get('[data-queue="AWAITING_REPLY"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="thread-back"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.query).toEqual({ queue: 'AWAITING_REPLY' })
    expect(wrapper.find('[data-test="thread-back"]').exists()).toBe(false)

    wrapper.unmount()
  })
})
