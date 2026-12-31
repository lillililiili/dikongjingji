import { expect, it } from 'vitest'
import { waybillHint, waybillInput } from '../application/aftersale-waybill'

it('requires a carrier and a 4–40 character shipment number before enabling submission', () => {
  const valid = { carrierName: ' 测试承运商 ', trackingNo: ' AB-1 ' }
  expect(waybillInput(valid)).toEqual({ carrierName: '测试承运商', trackingNo: 'AB-1' })
  expect(waybillHint({ ...valid, carrierName: ' ' })).toContain('承运商')
  expect(waybillInput({ ...valid, carrierName: ' ' })).toBeNull()
  for (const trackingNo of ['A', '000', '非法字符', 'A'.repeat(41)]) {
    expect(waybillInput({ ...valid, trackingNo })).toBeNull()
    expect(waybillHint({ ...valid, trackingNo })).toContain('运单号')
  }
})
