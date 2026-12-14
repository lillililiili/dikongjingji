import { describe, expect, it } from 'vitest'

import {
  DETAIL_PRIMARY_ACTION_LABELS,
  createDetailPrimaryIntent,
  resolveDetailPrimaryAction,
  resolveReservationTargetUrl,
} from '../application/detail/inspection-detail-actions'
import bottomBarSource from '../presentation/detail/components/ServiceDetailBottomBar.vue?raw'
import detailShellSource from '../../../pages/service/inspection/detail.vue?raw'
import { serviceCitiesLabel } from '../presentation/detail/service-cities-label'

describe('M03 primary action (InspDetailPark)', () => {
  it('uses the handling method of the selected listing', () => {
    expect(resolveDetailPrimaryAction('REQUEST_QUOTE', true)).toBe('PUBLISH_DEMAND')
    expect(resolveDetailPrimaryAction('REQUEST_QUOTE', false)).toBe('NONE')
    expect(resolveDetailPrimaryAction('RESERVE', true)).toBe('RESERVE_SERVICE')
    expect(resolveDetailPrimaryAction('CONSULT', true)).toBe('CONSULT')
    expect(resolveDetailPrimaryAction('NONE', true)).toBe('NONE')
    expect(DETAIL_PRIMARY_ACTION_LABELS.PUBLISH_DEMAND).toBe('向这家询价')
    expect(DETAIL_PRIMARY_ACTION_LABELS.RESERVE_SERVICE).toBe('立即预约')
  })

  it('builds the typed intent for each action with stable ids only', () => {
    expect(createDetailPrimaryIntent('PUBLISH_DEMAND', ' park-1 ', '370500')).toEqual({
      type: 'PUBLISH_DEMAND',
      serviceId: 'park-1',
      cityCode: '370500',
    })
    expect(createDetailPrimaryIntent('PUBLISH_DEMAND', 'park-1')).toEqual({
      type: 'PUBLISH_DEMAND',
      serviceId: 'park-1',
    })
    expect(createDetailPrimaryIntent('RESERVE_SERVICE', 'power-1', '370500')).toEqual({
      type: 'RESERVE_SERVICE',
      serviceId: 'power-1',
      cityCode: '370500',
    })
  })

  // F15（链路 1B-4）：游客点“立即预约”先登录，登录后回到带同一服务的预约页；已登录直接进表单。
  it('sends a guest to the login first and brings them back to the booking form', () => {
    const intent = { type: 'RESERVE_SERVICE' as const, serviceId: 'power-1', cityCode: '370500' }
    const bookingUrl = '/pages/service/inspection/booking?serviceId=power-1&cityCode=370500'

    expect(resolveReservationTargetUrl(intent, true)).toBe(bookingUrl)
    expect(resolveReservationTargetUrl(intent, false))
      .toBe(`/pages/service/inspection/login?returnUrl=${encodeURIComponent(bookingUrl)}`)
    expect(detailShellSource).toContain('resolveReservationTargetUrl(intent, Boolean(getBookingAuthContext().getAccessToken()))')
  })

  it('lets the host open the demand form with 巡检 picked, behind the demand gateway', () => {
    expect(detailShellSource).toContain("PUBLISH_DEMAND: DEMAND_PREVIEW_ENABLED ? 'ENABLED' : 'HIDDEN'")
    expect(detailShellSource).toContain("type: 'INSPECTION'")
    expect(detailShellSource).toContain('sourceServiceId: intent.serviceId')
    expect(detailShellSource).toContain('@publish-demand="handlePublishDemand"')
    expect(bottomBarSource).toContain("{{ unavailable ? '暂不可预约' : label }}")
  })
})

describe('M03 provider row service cities (InspDetail)', () => {
  const cities = [
    { code: '370500', name: '东营市' },
    { code: '370100', name: '济南市' },
  ]

  it('names only the city the page is open in, without 市', () => {
    expect(serviceCitiesLabel(cities, '370500')).toBe('可服务城市 东营')
    expect(serviceCitiesLabel(cities, '370100')).toBe('可服务城市 济南')
  })

  it('names the first city and the count when the page city is not listed', () => {
    expect(serviceCitiesLabel(cities, '999999')).toBe('可服务城市 东营等 2 城')
    expect(serviceCitiesLabel([cities[1]], '999999')).toBe('可服务城市 济南')
    expect(serviceCitiesLabel([], '370500')).toBe('')
  })
})
