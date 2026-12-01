import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { expect, it, vi } from 'vitest'

import type { OpsCourseSummary } from './course-api'

const get = vi.fn()
const remove = vi.fn()
const confirmAction = vi.fn()
const showError = vi.fn()
vi.mock('@/core/http', () => ({ http: { get, delete: remove } }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction, showError }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
const { default: CourseListPage } = await import('./CourseListPage.vue')

it('只显示可删除草稿的按钮，支持取消和失败重试，成功后刷新', async () => {
  const draft: OpsCourseSummary = {
    courseId: 'draft', title: '新建草稿', mode: 'ONLINE', topic: 'DRONE', status: 'DRAFT', version: 2,
    deletable: true, organizationName: '开课机构', priceAmountMinor: null, lessonCount: 0,
    activityId: null, sortOrder: 0, updatedAt: '2026-12-01T00:00:00Z',
  }
  const used = { ...draft, courseId: 'used', title: '已关联商品', deletable: false }
  let rows = [draft, used]
  get.mockImplementation(async () => ({ page: 1, size: 20, total: rows.length, items: rows }))
  const wrapper = mount(CourseListPage, {
    global: { plugins: [ElementPlus], stubs: { DataOriginColumn: true, CourseCreateDialog: true } },
  })
  const buttons = () => wrapper.findAll('button').filter(button => button.text() === '删除草稿')
  try {
    await flushPromises()
    expect(buttons()).toHaveLength(1)
    confirmAction.mockResolvedValueOnce(false)
    await buttons()[0]!.trigger('click')
    await flushPromises()
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(draft.title) }))
    expect(remove).not.toHaveBeenCalled()

    confirmAction.mockResolvedValue(true)
    const failure = new Error('版本冲突')
    remove.mockRejectedValueOnce(failure)
    await buttons()[0]!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith(failure)
    expect(buttons()).toHaveLength(1)

    remove.mockImplementationOnce(async () => { rows = [used] })
    await buttons()[0]!.trigger('click')
    await flushPromises()
    expect(remove).toHaveBeenCalledWith('/api/v1/ops/courses/draft', { query: { version: 2 } })
    expect(buttons()).toHaveLength(0)
    expect(wrapper.text()).toContain(used.title)
  } finally {
    wrapper.unmount()
  }
})
