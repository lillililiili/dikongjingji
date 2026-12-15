import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElDatePicker, ElInput, ElRadioGroup, ElSelect } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ApiClient } from '@/core/http/api-client'
import { ApiRequestError } from '@/core/http/api-error'
import FlightTaskDialog from './FlightTaskDialog.vue'
import FlightTaskSection from './FlightTaskSection.vue'
import { canDispatchFlightTasks, createFlightTaskApi, type FlightTask } from './flight-task-api'
import type { ServiceOrder, ServiceOrderPayment } from './service-order-api'

const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }))
vi.mock('@/core/http', () => ({ http }))

const task: FlightTask = {
  id: 'task/1', orderId: 'order/2', title: '拍摄北区', plannedStartAt: '2026-12-05T09:00:00+08:00',
  pilotId: null, pilotName: null, status: 'AVAILABLE', canTransfer: false, version: 7, progress: [],
}
const base = '/api/v1/provider/service-orders/order%2F2/flight-tasks'
const globals = { plugins: [ElementPlus] }
function press(label: string) {
  const button = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.el-dialog button'))
    .find((candidate) => candidate.textContent?.trim() === label)
  if (!button) throw new Error('找不到按钮 ' + label)
  button.click()
}
async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await flushPromises()
}

describe('服务商飞行作业', () => {
  it('地面测绘不能派飞行作业，空地协同仍可派工', () => {
    const order = { type: 'SURVEY', status: 'IN_SERVICE', payment: { paidAt: task.plannedStartAt } } as ServiceOrder
    expect(canDispatchFlightTasks({ ...order, quote: { serviceMethod: 'GROUND_SURVEY' } })).toBe(false)
    expect(canDispatchFlightTasks({ ...order, quote: { serviceMethod: 'HYBRID_SURVEY' } })).toBe(true)
  })

  beforeEach(() => vi.resetAllMocks())
  afterEach(() => { document.body.innerHTML = '' })

  it('仅航拍与测绘等飞行类订单在已付款的待开工、服务中及整改态可派工，地面维保支持或终态不可派工', () => {
    const payment = { paidAt: '2026-12-01T09:00:00Z' } as ServiceOrderPayment
    for (const type of ['AERIAL', 'SURVEY'] as const) {
      for (const status of ['AWAITING_START', 'IN_SERVICE', 'REWORK'] as const) {
        expect(canDispatchFlightTasks({ type, status, payment })).toBe(true)
        expect(canDispatchFlightTasks({ type, status, payment: { ...payment, paidAt: null } })).toBe(false)
      }
      for (const status of ['AWAITING_PAYMENT', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'TERMINATED'] as const) {
        expect(canDispatchFlightTasks({ type, status, payment })).toBe(false)
      }
    }
    for (const type of ['MAINTENANCE', 'TECH_SUPPORT'] as const) {
      expect(canDispatchFlightTasks({ type, status: 'IN_SERVICE', payment })).toBe(false)
    }
  })

  it('列出订单所属作业，指定、收回与撤销提交任务本身的版本', async () => {
    const api = createFlightTaskApi(http as unknown as ApiClient)
    const pilot = base + '/task%2F1/pilot'
    await api.list(task.orderId)
    await api.assign(task, 'p-1', 'assign-key')
    await api.recall(task, 'recall-key')
    await api.cancel(task, 'cancel-key')
    expect(http.get).toHaveBeenCalledWith(base)
    expect(http.put).toHaveBeenCalledWith(pilot, { pilotId: 'p-1' }, { ifMatch: 7, idempotencyKey: 'assign-key' })
    expect(http.delete.mock.calls).toEqual([
      [pilot, { ifMatch: 7, idempotencyKey: 'recall-key' }],
      [base + '/task%2F1', { ifMatch: 7, idempotencyKey: 'cancel-key' }],
    ])
  })

  it('发布作业及手动刷新时一起重读父单，以服务端最新的交付权限为准', async () => {
    http.get.mockResolvedValue({ items: [] })
    const order = { orderId: task.orderId, type: 'AERIAL', status: 'IN_SERVICE', payment: { paidAt: task.plannedStartAt } } as ServiceOrder
    const wrapper = mount(FlightTaskSection, { props: { order }, global: globals, attachTo: document.body })
    try {
      await settle()
      const action = (label: string) => wrapper.findAll('button').find((button) => button.text() === label)!
      await action('刷新作业').trigger('click')
      await action('添加飞行作业').trigger('click')
      wrapper.getComponent(FlightTaskDialog).vm.$emit('saved')
      expect(wrapper.emitted('refresh')).toHaveLength(2)
      await wrapper.setProps({ order: { ...order, version: 8 } })
      await settle()
      expect(http.get.mock.calls).toEqual([[base], [base]])
    } finally { wrapper.unmount() }
  })

  it('开放抢单使用北京时间；丢失响应后重试复用创建键', async () => {
    http.post.mockRejectedValueOnce(new Error('网络中断')).mockResolvedValue(task)
    const wrapper = mount(FlightTaskDialog, { props: { task: null, orderId: task.orderId }, global: globals, attachTo: document.body })
    try {
      await settle()
      wrapper.getComponent(ElInput).vm.$emit('update:modelValue', ' 拍摄北区 ')
      wrapper.getComponent(ElDatePicker).vm.$emit('update:modelValue', '2026-12-05T09:00:00')
      await settle()
      press('创建作业')
      await settle()
      expect(document.body.textContent).toContain('网络中断')
      press('创建作业')
      await settle()
      expect(http.post.mock.calls).toHaveLength(2)
      expect(http.post.mock.calls[0]).toEqual([base, { title: '拍摄北区', plannedStartAt: task.plannedStartAt }, {
        idempotencyKey: expect.any(String),
      }])
      expect(http.post.mock.calls[1]).toEqual(http.post.mock.calls[0])
      expect(wrapper.emitted('saved')).toHaveLength(1)
    } finally { wrapper.unmount() }
  })

  it('直接派工将飞手和新作业一并提交', async () => {
    http.get.mockResolvedValue({ items: [{ id: 'p1', displayName: '飞手甲', status: 'ACTIVE' }] })
    http.post.mockResolvedValue({ ...task, pilotId: 'p1', status: 'ASSIGNED' })
    const wrapper = mount(FlightTaskDialog, { props: { task: null, orderId: task.orderId }, global: globals, attachTo: document.body })
    try {
      await settle()
      wrapper.getComponent(ElInput).vm.$emit('update:modelValue', task.title)
      wrapper.getComponent(ElDatePicker).vm.$emit('update:modelValue', '2026-12-05T09:00:00')
      wrapper.getComponent(ElRadioGroup).vm.$emit('update:modelValue', 'direct')
      await settle()
      wrapper.getComponent(ElSelect).vm.$emit('update:modelValue', 'p1')
      await settle()
      press('创建作业')
      await settle()
      expect(http.post).toHaveBeenCalledWith(base, {
        title: task.title, plannedStartAt: task.plannedStartAt, pilotId: 'p1',
      }, { idempotencyKey: expect.any(String) })
      expect(http.put).not.toHaveBeenCalled()
      expect(wrapper.emitted('saved')).toHaveLength(1)
    } finally { wrapper.unmount() }
  })

  it.each([
    { canTransfer: false, status: 'AVAILABLE', label: '指定' },
    { canTransfer: true, status: 'IN_PROGRESS', label: '移交' },
  ] as const)('$label 飞手只接受在职人选，版本冲突后可刷新', async ({ canTransfer, status, label }) => {
    http.get.mockResolvedValue({ items: [
      { id: 'p1', displayName: '飞手甲', status: 'ACTIVE' }, { id: 'p2', displayName: '飞手乙', status: 'DISABLED' },
    ] })
    http.put.mockRejectedValue(new ApiRequestError(412, 'VERSION_CHANGED', '作业版本已变更', null))
    const wrapper = mount(FlightTaskDialog, {
      props: { task: { ...task, status, canTransfer }, orderId: task.orderId }, global: globals, attachTo: document.body,
    })
    try {
      await settle()
      const select = wrapper.getComponent(ElSelect)
      select.vm.$emit('update:modelValue', 'p2')
      await settle()
      press('确认' + label)
      await settle()
      expect(http.put).not.toHaveBeenCalled()
      select.vm.$emit('update:modelValue', 'p1')
      await settle()
      press('确认' + label)
      await settle()
      expect(http.put).toHaveBeenCalledWith(base + '/task%2F1/pilot', { pilotId: 'p1' }, { ifMatch: 7, idempotencyKey: expect.any(String) })
      press('查看最新安排')
      expect(wrapper.emitted('refresh')).toHaveLength(1)
    } finally { wrapper.unmount() }
  })
})
