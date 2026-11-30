import { describe, expect, it } from 'vitest'

import {
  beijingDateAfterDays,
  describeVisitChangeFailure,
  neighbourPlannedDates,
  shiftIsoDate,
  validateRescheduleRequest,
  validateReworkReason,
} from '../application/service-flow/visit-change'
import { createInspectionPlanApi } from '../data/service-flow/inspection-plan-api'
import acceptanceSheetSource from '../presentation/delivery/components/AcceptanceConfirmSheet.vue?raw'
import deliveryPageSource from '../presentation/delivery/pages/InspectionDeliveryPage.vue?raw'
import fulfillmentPageSource from '../presentation/fulfillment/pages/InspectionFulfillmentPage.vue?raw'
import timelineSource from '../presentation/fulfillment/components/VisitTimeline.vue?raw'

// F18（链路 1C-4）申请改期、F19（链路 1C-5）退回整改：客户端只查输入，能不能改、能不能退由服务端定。

describe('reschedule request input (F18)', () => {
  it('needs a date after today and a reason of at most 200 characters', () => {
    const today = '2026-11-29'
    expect(validateRescheduleRequest({ requestedDate: '', reason: '现场施工' }, today)).toBe('请选择新的巡检日期')
    expect(validateRescheduleRequest({ requestedDate: '2026-11-29', reason: '现场施工' }, today)).toBe('新日期要晚于今天')
    expect(validateRescheduleRequest({ requestedDate: '2026-12-05', reason: '  ' }, today)).toBe('请填写改期原因')
    expect(validateRescheduleRequest({ requestedDate: '2026-12-05', reason: '长'.repeat(201) }, today)).toBe('改期原因最多 200 字')
    expect(validateRescheduleRequest({ requestedDate: '2026-12-03', reason: '现场施工', plannedDate: '2026-12-03' }, today))
      .toBe('新日期和原定日期相同，请换一天')
    expect(validateRescheduleRequest({ requestedDate: '2026-12-05', reason: '现场施工' }, today)).toBeNull()
  })

  // 服务端要求新日期在上一次和下一次巡检之间，不满足时只回“方案信息无效”，这里先说清楚。
  it('keeps the new date between the visits before and after it', () => {
    const today = '2026-11-30'
    const visits = [
      { id: 'v2', visitNo: 2, plannedDate: '2026-12-10' },
      { id: 'v1', visitNo: 1, plannedDate: '2026-12-08' },
      { id: 'v3', visitNo: 3, plannedDate: '2026-12-14' },
    ]
    expect(neighbourPlannedDates(visits, 'v1')).toEqual({ previousDate: undefined, nextDate: '2026-12-10' })
    expect(neighbourPlannedDates(visits, 'v2')).toEqual({ previousDate: '2026-12-08', nextDate: '2026-12-14' })
    expect(neighbourPlannedDates(visits, 'missing')).toEqual({})
    const second = { reason: '现场施工', plannedDate: '2026-12-10', previousDate: '2026-12-08', nextDate: '2026-12-14' }
    expect(validateRescheduleRequest({ ...second, requestedDate: '2026-12-08' }, today)).toBe('新日期要晚于上一次巡检（12/08）')
    expect(validateRescheduleRequest({ ...second, requestedDate: '2026-12-14' }, today)).toBe('新日期要早于下一次巡检（12/14）')
    expect(validateRescheduleRequest({ ...second, requestedDate: '2026-12-11' }, today)).toBeNull()
    expect(shiftIsoDate('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftIsoDate('2026-12-01', -1)).toBe('2026-11-30')
  })

  it('counts days in Beijing time', () => {
    const lateEvening = new Date('2026-11-29T17:30:00Z') // 2026-11-30 01:30 in Beijing
    expect(beijingDateAfterDays(0, lateEvening)).toBe('2026-11-30')
    expect(beijingDateAfterDays(1, lateEvening)).toBe('2026-12-01')
  })

  it('posts requestInspectionVisitReschedule with the visit version', async () => {
    const sent: Array<{ url: string; method: string; data?: unknown; headers?: Record<string, string> }> = []
    const api = createInspectionPlanApi(
      { request: async (input) => { sent.push(input); return {} as never }, putFile: async () => ({ etag: 'unused' }) },
      { getAccessToken: () => 'token-1' },
    )

    await api.requestVisitReschedule('order-1', 'visit-2', 7, '2026-12-05', '现场施工')

    expect(sent).toEqual([{
      url: '/api/v1/inspection/service-orders/order-1/visits/visit-2/reschedule-requests',
      method: 'POST',
      data: { requestedDate: '2026-12-05', reason: '现场施工' },
      headers: { Authorization: 'Bearer token-1', 'If-Match': '"7"' },
    }])
  })

  it('is offered on the visit card only when the server marks the visit reschedulable', () => {
    expect(timelineSource).toContain('v-if="row.canReschedule"')
    expect(timelineSource).toContain("emit('reschedule', row.id)")
    expect(fulfillmentPageSource).toContain('@reschedule="openReschedule"')
    expect(fulfillmentPageSource).toContain('inspectionPlanApi.requestVisitReschedule(current.id, visit.id, visit.version, requestedDate, reason)')
  })
})

describe('return for rework input (F19)', () => {
  it('needs a reason of 1 to 500 characters', () => {
    expect(validateReworkReason('   ')).toBe('请写明需要整改的地方')
    expect(validateReworkReason('长'.repeat(501))).toBe('整改原因最多 500 字')
    expect(validateReworkReason('缺陷清单缺少 12 号塔的照片')).toBeNull()
  })

  it('posts returnInspectionVisitForRework with the visit version', async () => {
    const sent: Array<{ url: string; method: string; data?: unknown; headers?: Record<string, string> }> = []
    const api = createInspectionPlanApi(
      { request: async (input) => { sent.push(input); return {} as never }, putFile: async () => ({ etag: 'unused' }) },
      { getAccessToken: () => 'token-1' },
    )

    await api.returnVisitForRework('order-1', 'visit-1', 3, '缺陷清单缺少照片')

    expect(sent).toEqual([{
      url: '/api/v1/inspection/service-orders/order-1/visits/visit-1/rework',
      method: 'POST',
      data: { reason: '缺陷清单缺少照片' },
      headers: { Authorization: 'Bearer token-1', 'If-Match': '"3"' },
    }])
  })

  it('sits in the acceptance sheet, asks once more, and never refunds on its own', () => {
    expect(acceptanceSheetSource).toContain('data-testid="acceptance-rework"')
    expect(acceptanceSheetSource).toContain("emit('rework')")
    expect(deliveryPageSource).toContain('@rework="openReworkSheet"')
    expect(deliveryPageSource).toContain('await confirmInspectionVisitRework(currentVisit.visitNo)')
    expect(deliveryPageSource).toContain('inspectionPlanApi.returnVisitForRework(serviceOrderId.value, currentVisit.id, currentVisit.version, reason)')
    expect(deliveryPageSource).not.toContain('refund')
  })
})

describe('change failure messages', () => {
  it('names a version conflict, passes the server reason through, and falls back on network errors', () => {
    expect(describeVisitChangeFailure({ status: 412, code: 'INS_VERSION_CONFLICT', message: 'x' }, '失败'))
      .toBe('这次巡检刚有变化，已为你刷新，请再试一次')
    expect(describeVisitChangeFailure(
      { status: 409, code: 'INS_RESCHEDULE_NOT_ALLOWED', message: '巡检开始前 24 小时内或已有待处理的申请，不能再申请改期' },
      '失败',
    )).toBe('巡检开始前 24 小时内或已有待处理的申请，不能再申请改期')
    expect(describeVisitChangeFailure({ status: 0, code: 'NETWORK_ERROR', message: '网络连接失败' }, '失败')).toBe('失败')
    expect(describeVisitChangeFailure(undefined, '失败')).toBe('失败')
  })
})
