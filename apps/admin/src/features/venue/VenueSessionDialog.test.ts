import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OpsVenueProject, OpsVenueSession, VenueApi } from './venue-api'

const confirmAction = vi.fn()
const notifyRecorded = vi.fn()
const showError = vi.fn()
vi.mock('@/core/ui/feedback', () => ({ confirmAction, notifyRecorded, showError }))

const { default: VenueSessionDialog } = await import('./VenueSessionDialog.vue')

const PROJECT: OpsVenueProject = {
  projectId: 'b4000000-0000-4000-8000-000000000101',
  name: '机器狗巡逻',
  coverUrl: null,
  durationMinutes: 60,
  priceAmountMinor: 0,
  minAge: 12,
  capacity: 8,
  limitNote: null,
  sortOrder: 0,
  status: 'ACTIVE',
  upcomingSessionCount: 0,
  nextSessionAt: null,
  version: 1,
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function footerButton(text: string): HTMLButtonElement {
  const buttons = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button'))
  const button = buttons.find((candidate) => candidate.textContent?.includes(text))
  if (!button) throw new Error(`no ${text} button`)
  return button
}

describe('单场新增与编辑弹窗', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    confirmAction.mockReset()
    notifyRecorded.mockReset()
    showError.mockReset()
  })

  it('新增场次时选开始时间默认按项目时长推算结束时间，也支持手动改时长后提交', async () => {
    const created: OpsVenueSession = {
      sessionId: 's-new',
      projectId: PROJECT.projectId,
      startsAt: '2027-05-01T02:00:00Z',
      endsAt: '2027-05-01T03:30:00Z',
      capacity: 12,
      bookedCount: 0,
      activeBookingCount: 0,
      status: 'ACTIVE',
      version: 0,
    }
    const createSession = vi.fn().mockResolvedValue(created)
    confirmAction.mockResolvedValue(true)

    const wrapper = mount(VenueSessionDialog, {
      props: { api: { createSession } as unknown as VenueApi, venueId: 'v1', open: false, project: PROJECT },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await wrapper.setProps({ open: true })
    await settle()

    const pickers = wrapper.findAllComponents({ name: 'ElDatePicker' })
    pickers[0]!.vm.$emit('update:modelValue', '2027-05-01 10:00')
    await settle()
    // 默认按项目 60 分钟推算为 11:00
    expect(pickers[1]!.props('modelValue')).toBe('2027-05-01 11:00')

    // 手动改为 11:30、名额改为 12
    pickers[1]!.vm.$emit('update:modelValue', '2027-05-01 11:30')
    wrapper.findComponent({ name: 'ElInputNumber' }).vm.$emit('update:modelValue', 12)
    await settle()

    footerButton('保存').click()
    await settle()

    expect(confirmAction).toHaveBeenCalledOnce()
    expect(createSession).toHaveBeenCalledWith('v1', PROJECT.projectId, {
      startsAt: '2027-05-01 10:00',
      endsAt: '2027-05-01 11:30',
      capacity: 12,
    })
    expect(wrapper.emitted('saved')).toEqual([[created]])
    wrapper.unmount()
  })

  it('编辑已有预约的场次时锁住起止时间，仅允许调整不小于已约人数的名额', async () => {
    const booked: OpsVenueSession = {
      sessionId: 's-booked',
      projectId: PROJECT.projectId,
      startsAt: '2027-05-02T06:00:00Z',
      endsAt: '2027-05-02T07:00:00Z',
      capacity: 8,
      bookedCount: 3,
      activeBookingCount: 2,
      status: 'ACTIVE',
      version: 5,
    }
    const updateSession = vi.fn().mockResolvedValue({ ...booked, capacity: 10, version: 6 })
    confirmAction.mockResolvedValue(true)

    const wrapper = mount(VenueSessionDialog, {
      props: { api: { updateSession } as unknown as VenueApi, venueId: 'v1', open: true, project: PROJECT, session: booked },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await settle()

    const pickers = wrapper.findAllComponents({ name: 'ElDatePicker' })
    expect(pickers[0]!.props('disabled')).toBe(true)
    expect(pickers[1]!.props('disabled')).toBe(true)
    expect(document.body.textContent).toContain('这一场已有预约')

    wrapper.findComponent({ name: 'ElInputNumber' }).vm.$emit('update:modelValue', 10)
    await settle()
    footerButton('保存').click()
    await settle()

    expect(updateSession).toHaveBeenCalledWith('v1', 's-booked', {
      startsAt: '2027-05-02 14:00',
      endsAt: '2027-05-02 15:00',
      capacity: 10,
    }, 5)
    wrapper.unmount()
  })
})
