import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CurrentProviderPlan, InspectionWorkbenchApi, ServiceVisit } from './inspection-workbench-api'
import DeliveryPublishDialog from './DeliveryPublishDialog.vue'

const { confirmAction } = vi.hoisted(() => ({ confirmAction: vi.fn() }))
vi.mock('@/core/ui/feedback', () => ({ confirmAction, showError: vi.fn() }))

const visit: ServiceVisit = {
  id: 'visit', serviceOrderId: 'order', visitNo: 2, status: 'IN_PROGRESS', progress: [],
  version: 6, plannedDate: '2026-12-15',
}
const order = {
  serviceOrderNo: 'FW-1208',
  serviceSnapshot: {
    serviceTitle: '园区设备巡查', serviceId: null, serviceDate: visit.plannedDate, cityCode: '370500',
    lineLengthMeters: 500, location: { address: '园区' }, inspectionItems: [],
  },
}
const plan: CurrentProviderPlan = {
  id: 'plan', planNo: 'SP1', planVersion: 2, totalAmountMinor: 10000, paymentNodes: [],
  serviceDate: visit.plannedDate, visits: [{ plannedDate: visit.plannedDate }], validUntil: '2026-12-12',
  planItems: [], summary: null, scopeSummary: null, serviceMethods: [{ code: 'GROUND', label: '机器狗巡检' }],
  deliveryTerms: { reportDueHours: 24, mediaRetentionDays: 90 },
  deliverables: [{ code: 'R', label: '园区巡查报告', fileType: 'INSPECTION_REPORT' }],
}
const upload = vi.fn<InspectionWorkbenchApi['uploadDeliveryFile']>()
const publish = vi.fn<InspectionWorkbenchApi['publishDelivery']>()
let destroy: () => void
const body = () => document.querySelector('.el-dialog')!.textContent!
async function open(deliverables = plan.deliverables, current = visit) {
  const wrapper = mount(DeliveryPublishDialog, {
    attachTo: document.body, global: { plugins: [ElementPlus] },
    props: { api: { uploadDeliveryFile: upload, publishDelivery: publish } as unknown as InspectionWorkbenchApi,
      plan: { ...plan, deliverables }, visit: current, order },
  })
  destroy = () => wrapper.unmount()
  await flushPromises()
  return wrapper
}
async function click(label: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('.el-dialog button')]
    .find(b => b.textContent?.trim() === label)
  if (!button) throw new Error('找不到按钮 ' + label)
  button.click()
  await flushPromises()
}
async function enter(label: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(`.el-dialog input[aria-label="${label}"]`)!
  input.value = value
  input.dispatchEvent(new Event('input'))
  input.dispatchEvent(new Event('change'))
  await flushPromises()
}
async function select(selector: string, ...files: File[]) {
  const input = document.querySelector<HTMLInputElement>(selector)!
  Object.defineProperty(input, 'files', { configurable: true, value: files })
  input.dispatchEvent(new Event('change'))
  await flushPromises()
}
const file = (name: string) => new File(['file'], name)
const pdf = 'input[accept=".pdf"]'
const bulk = 'input[type=file][multiple]'

describe('巡检交付工作台', () => {
  beforeEach(() => {
    confirmAction.mockReset().mockResolvedValue(true)
    upload.mockReset().mockImplementation(async (_id, f) => f.type)
    publish.mockReset().mockResolvedValue({})
  })
  afterEach(() => { destroy(); document.body.innerHTML = '' })

  it('只显示约定类型，拒绝空文件、超大文件、超长文件名及错误格式，整改可读客户原话', async () => {
    await open(plan.deliverables, { ...visit, status: 'REWORK', rework: { reason: '补充夜间温度', requestedAt: '2026-12-15' } })
    expect(body()).toContain('补充夜间温度')
    expect(body()).toContain('园区巡查报告')
    expect(document.querySelectorAll('input[type=file]')).toHaveLength(1)
    for (const invalid of [new File([], '空.pdf'), Object.defineProperty(file('大.pdf'), 'size', { value: 2 ** 30 + 1 }),
      file('a'.repeat(117) + '.pdf'), file('报告.zip')]) {
      await select(pdf, invalid)
      await click('上传并发布')
      expect(confirmAction).not.toHaveBeenCalled()
      expect(body()).toContain('0 / 1')
    }
    await select(pdf, file('巡查.PDF'))
    await click('上传并发布')
    expect(body()).toContain('至少填一项')
    await click('添加指标')
    await enter('指标数值', '8.125')
    await enter('指标单位', '台')
    await click('上传并发布')
    expect(upload).not.toHaveBeenCalled()
    expect(body()).toContain('指标名称')
    await enter('指标名称', ' 复核设备 ')
    await click('上传并发布')
    expect(confirmAction.mock.calls[0]?.[0].message).toContain('替换')
    expect(publish.mock.calls[0]?.[1]).toMatchObject({ issueCount: 0, issueSummary: [],
      towerCount: null, inspectedLengthMeters: null, metrics: [{ label: '复核设备', value: 8.125, unit: '台' }],
      files: [{ type: 'INSPECTION_REPORT', displayName: '巡查.PDF', itemCount: null, pointCount: null }] })
  })

  it('方案未标格式时收齐四类，批量匹配不覆盖重复项，校验点位、数量和分组后发布', async () => {
    await open([{ code: 'D', label: '巡检材料', fileType: null }])
    await select(bulk, file('点位.kml'), file('报告.pdf'), file('影像.zip'), file('隐患.xlsx'))
    await select(bulk, file('其他.pdf'))
    expect(body()).toContain('报告.pdf')
    expect(body()).toContain('4 / 4')
    await enter('杆塔数量', '4')
    await enter('点位数量', '3')
    await click('上传并发布')
    expect(body()).toContain('点位数')
    expect(upload).not.toHaveBeenCalled()
    await click('填入 4')
    await enter('影像张数', '2.5')
    await click('上传并发布')
    expect(upload).not.toHaveBeenCalled()
    await enter('影像张数', '2')
    await click('添加问题')
    await enter('分组名称', '严重')
    await enter('问题数量', '2')
    await click('添加问题')
    const row = document.querySelectorAll<HTMLInputElement>('input[aria-label="分组名称"]')[1]!
    row.value = '一般'
    row.dispatchEvent(new Event('input'))
    await click('上传并发布')
    expect(publish.mock.calls[0]?.[1]).toMatchObject({ towerCount: 4, issueCount: 3, issueGroupBy: 'SEVERITY',
      issueSummary: [{ groupName: '严重', count: 2 }, { groupName: '一般', count: 1 }],
      files: [{ type: 'IMAGE_ARCHIVE', itemCount: 2 }, { type: 'DEFECT_LIST' },
        { type: 'POINT_KML', pointCount: 4, itemCount: null }, { type: 'INSPECTION_REPORT', displayName: '报告.pdf' }] })
  })

  it('上传中锁定表单，重试跳过已完成文件，发布响应丢失时沿用同一请求键', async () => {
    let finish: (value: string) => void = () => { throw new Error('未开始上传') }
    upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockRejectedValueOnce(new Error('上传中断'))
    publish.mockRejectedValueOnce(new Error('响应超时'))
    const wrapper = await open([...plan.deliverables, { code: 'I', label: '现场影像', fileType: 'IMAGE_ARCHIVE' }])
    await select(bulk, file('影像.zip'), file('报告.pdf'))
    await enter('巡检长度', '500')
    await click('上传并发布')
    expect(document.querySelector<HTMLInputElement>(pdf)?.disabled).toBe(true)
    expect(document.querySelector('.el-dialog__headerbtn')).toBeNull()
    expect(wrapper.emitted('close')).toBeUndefined()
    finish('zip-id')
    await flushPromises()
    expect(body()).toContain('上传中断')
    expect(publish).not.toHaveBeenCalled()
    await click('上传并发布')
    expect(body()).toContain('响应超时')
    await click('上传并发布')
    expect(upload.mock.calls.map(args => args[1].type)).toEqual(['IMAGE_ARCHIVE', 'INSPECTION_REPORT', 'INSPECTION_REPORT'])
    expect(upload.mock.calls[1]?.[1].idempotencyKey).not.toBe(upload.mock.calls[2]?.[1].idempotencyKey)
    expect(publish.mock.calls).toHaveLength(2)
    expect(publish.mock.calls[1]).toEqual(publish.mock.calls[0])
    expect(wrapper.emitted('published')).toHaveLength(1)
  })

  it('清单和统计不符时提醒核对，允许按实际情况发布。替换文件时清空旧数量', async () => {
    await open([{ code: 'D', fileType: 'DEFECT_LIST', label: '现场异常清单' }])
    expect(body()).toContain('园区设备巡查')
    await enter('清单项数', '3')
    await select('input[accept=".xlsx"]', file('旧版.xlsx'))
    expect(body()).toContain('缺陷清单填了 3 项')
    await select('input[accept=".xlsx"]', file('新版.xlsx'))
    expect(body()).not.toContain('缺陷清单填了 3 项')
    await enter('清单项数', '1')
    await enter('巡检长度', '0')
    await click('添加问题')
    await enter('分组名称', '一般')
    await enter('问题数量', '2')
    await click('上传并发布')
    expect(confirmAction.mock.calls[0]?.[0].message).toContain('缺陷清单填了 1 项，问题统计为 2 处')
    expect(publish.mock.calls[0]?.[1].files[0]).toMatchObject({ displayName: '新版.xlsx', itemCount: 1 })
  })

  it('取消编辑和取消发布均保留填写内容，改数值后重试沿用已传文件并更新发布键', async () => {
    const wrapper = await open()
    await select(pdf, file('园区.pdf'))
    await enter('巡检长度', '17')
    confirmAction.mockResolvedValueOnce(false).mockResolvedValueOnce(false)
    await click('取消')
    await click('上传并发布')
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(upload).not.toHaveBeenCalled()
    publish.mockRejectedValueOnce(new Error('网络异常'))
    await click('上传并发布')
    await enter('巡检长度', '18')
    await click('上传并发布')
    expect(upload).toHaveBeenCalledTimes(1)
    expect(publish.mock.calls.map(args => args[1].inspectedLengthMeters)).toEqual([17, 18])
    expect(publish.mock.calls[1]?.[2]).not.toBe(publish.mock.calls[0]?.[2])
  })
})
