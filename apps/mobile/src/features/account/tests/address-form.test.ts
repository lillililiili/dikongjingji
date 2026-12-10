import { describe, expect, it, vi } from 'vitest'

import { wgs84ToGcj02 } from '../../../shared/map/map-coordinate'
import { describeRegion, regionOfCity } from '../application/address-book'
import {
  EMPTY_ADDRESS_FORM,
  composeAddressDetail,
  findAddressFormProblems,
  formFromAddress,
  formatAddressLine,
  maskPhone,
  parseSmartAddressText,
  splitAddressDetail,
  stripRegionPrefix,
  trimAddressForm,
} from '../application/address-form'
import {
  createAddressMapService,
  defaultCityCenterWgs84,
  gcj02ToWgs84,
  panMercatorPoint,
} from '../application/address-map'
import { createAddressApi } from '../data/address-api'
import type { Address } from '../domain/address'

const ADDRESS: Address = {
  addressId: 'a1',
  recipientName: '王女士',
  phone: '13800002026',
  region: { provinceCode: '370000', provinceName: '山东省', cityCode: '370500', cityName: '东营市' },
  detail: '东营区 示例路 88 号',
  isDefault: true,
}

const PROVINCES = [
  { code: '370000', name: '山东省', pinyin: '', initials: '', cities: [
    { code: '370100', name: '济南市', pinyin: '', initials: '', provinceCode: '370000', provinceName: '山东省' },
    { code: '370500', name: '东营市', pinyin: '', initials: '', provinceCode: '370000', provinceName: '山东省' },
  ] },
  { code: '110000', name: '北京市', pinyin: '', initials: '', cities: [
    { code: '110100', name: '北京市', pinyin: '', initials: '', provinceCode: '110000', provinceName: '北京市' },
  ] },
]

describe('address form', () => {
  it('accepts a complete form and names what is missing otherwise', () => {
    const form = { recipientName: '王女士', phone: '13800002026', cityCode: '370500', detail: '示例路 88 号', isDefault: false }
    expect(findAddressFormProblems(form)).toEqual([])
    expect(findAddressFormProblems(EMPTY_ADDRESS_FORM)).toEqual(['NAME', 'PHONE', 'CITY', 'DETAIL'])
    expect(findAddressFormProblems({ ...form, phone: '12800002026' })).toEqual(['PHONE'])
    expect(findAddressFormProblems({ ...form, recipientName: '  ' })).toEqual(['NAME'])
    expect(findAddressFormProblems({ ...form, detail: 'x'.repeat(81) })).toEqual(['DETAIL'])
    expect(findAddressFormProblems({ ...form, latitude: 36.65, longitude: null })).toEqual(['LOCATION'])
    expect(findAddressFormProblems({ ...form, latitude: 95, longitude: 117.1 })).toEqual(['LOCATION'])
    expect(findAddressFormProblems({ ...form, tag: '超长地址标签超过十二个字符' })).toEqual(['TAG'])
  })

  it('trims optional map pin coordinates, landmark name and tag', () => {
    expect(trimAddressForm({
      recipientName: ' 张伟 ',
      phone: ' 13800138000 ',
      cityCode: '370100',
      detail: ' 历下区工业北路71号 3号楼501 ',
      isDefault: true,
      locationName: ' 龙湖星耀广场 ',
      latitude: 36.69654321,
      longitude: 117.13043219,
      tag: ' 公司 ',
    })).toEqual({
      recipientName: '张伟',
      phone: '13800138000',
      cityCode: '370100',
      detail: '历下区工业北路71号 3号楼501',
      isDefault: true,
      locationName: '龙湖星耀广场',
      latitude: 36.696543,
      longitude: 117.130432,
      tag: '公司',
    })
  })

  it('splits and composes street address and house number cleanly', () => {
    expect(composeAddressDetail('历下区工业北路71号 龙湖星耀广场', '3号楼2单元501室'))
      .toBe('历下区工业北路71号 龙湖星耀广场 3号楼2单元501室')
    expect(splitAddressDetail('历下区工业北路71号 龙湖星耀广场 3号楼2单元501室', '龙湖星耀广场'))
      .toEqual({ streetAddress: '历下区工业北路71号 龙湖星耀广场', houseNo: '3号楼2单元501室' })
    expect(splitAddressDetail('东营区示例路88号 5号楼102室'))
      .toEqual({ streetAddress: '东营区示例路88号', houseNo: '5号楼102室' })
    expect(stripRegionPrefix('山东省济南市历下区工业北路71号', '山东省', '济南市'))
      .toBe('历下区工业北路71号')
  })

  it('parses pasted smart address text into name, phone, city, street and house number', () => {
    const parsed = parseSmartAddressText(
      '收货人：张伟 手机号：138-0013-8000 地址：山东省济南市历下区工业北路71号龙湖星耀广场 3号楼2单元501室',
      PROVINCES,
    )
    expect(parsed).toEqual({
      recipientName: '张伟',
      phone: '13800138000',
      cityCode: '370100',
      streetAddress: '历下区工业北路71号龙湖星耀广场',
      houseNo: '3号楼2单元501室',
    })
  })

  it('round-trips an address and trims what is sent', () => {
    expect(formFromAddress(ADDRESS)).toEqual({
      recipientName: '王女士', phone: '13800002026', cityCode: '370500', detail: '东营区 示例路 88 号', isDefault: true,
    })
    expect(trimAddressForm({ recipientName: ' 王女士 ', phone: ' 13800002026 ', cityCode: '370500', detail: ' x ', isDefault: false }))
      .toEqual({ recipientName: '王女士', phone: '13800002026', cityCode: '370500', detail: 'x', isDefault: false })
  })

  it('masks the phone and writes the address on one line', () => {
    expect(maskPhone('13800002026')).toBe('138****2026')
    expect(maskPhone('12345')).toBe('12345')
    expect(formatAddressLine(ADDRESS)).toBe('山东省东营市东营区 示例路 88 号')
    expect(formatAddressLine({ ...ADDRESS, region: { provinceCode: '110000', provinceName: '北京市', cityCode: '110100', cityName: '北京市' } }))
      .toBe('北京市东营区 示例路 88 号')
  })

  it('finds the province of a city for the picker', () => {
    expect(regionOfCity(PROVINCES, '370500')).toEqual({ provinceCode: '370000', cityCode: '370500' })
    expect(regionOfCity(PROVINCES, '999999')).toEqual({ provinceCode: null, cityCode: null })
    expect(describeRegion(PROVINCES, { provinceCode: '370000', cityCode: '370500' })).toBe('山东省 东营市')
    expect(describeRegion(PROVINCES, { provinceCode: '110000', cityCode: '110100' })).toBe('北京市')
    expect(describeRegion(PROVINCES, { provinceCode: null, cityCode: null })).toBeNull()
  })
})

describe('address api', () => {
  it('reads, creates, updates and deletes with the caller\'s token', async () => {
    const request = vi.fn().mockResolvedValue({ ...ADDRESS, items: [ADDRESS] })
    const api = createAddressApi(request)
    const form = formFromAddress(ADDRESS)

    await api.list('t')
    await api.create('t', form)
    await api.update('t', 'a 1', form)
    await api.remove('t', 'a 1')

    expect(request.mock.calls.map(([input]) => [input.method, input.url, input.data])).toEqual([
      ['GET', '/api/v1/account/addresses', undefined],
      ['POST', '/api/v1/account/addresses', form],
      ['PUT', '/api/v1/account/addresses/a%201', form],
      ['DELETE', '/api/v1/account/addresses/a%201', undefined],
    ])
    expect(request.mock.calls.every(([input]) => input.headers.Authorization === 'Bearer t')).toBe(true)
  })
})

describe('address map projection and search service', () => {
  it('inverts wgs84ToGcj02 within sub-meter tolerance and pans Web Mercator pixels', () => {
    const jinanWgs = defaultCityCenterWgs84('370100')
    const gcj = wgs84ToGcj02(jinanWgs)
    const back = gcj02ToWgs84(gcj)
    expect(back.latitude).toBeCloseTo(jinanWgs.latitude, 5)
    expect(back.longitude).toBeCloseTo(jinanWgs.longitude, 5)

    const pannedEast = panMercatorPoint(gcj, 120, 0, 16)
    expect(pannedEast.longitude).toBeGreaterThan(gcj.longitude)
    const pannedSouth = panMercatorPoint(gcj, 0, 120, 16)
    expect(pannedSouth.latitude).toBeLessThan(gcj.latitude)
  })

  it('searches POIs via /api/v1/platform/map/search and falls back to /api/v1/platform/map-places', async () => {
    const request = vi.fn().mockResolvedValueOnce({
      mapAvailable: true,
      center: { longitude: 117.1365, latitude: 36.6978 },
      places: [{
        name: '龙湖星耀广场',
        address: '历下区工业北路71号',
        source: '高德地图',
        point: { longitude: 117.1304, latitude: 36.6965 },
        mapPoint: { longitude: 117.1365, latitude: 36.6978 },
      }],
    }).mockRejectedValueOnce(new Error('404 not restarted')).mockResolvedValueOnce([{
      placeId: '370500:park',
      name: '东营科技园',
      address: '府前大街55号',
      latitude: 37.4347,
      longitude: 118.6749,
    }])

    const service = createAddressMapService({ request })
    const primary = await service.search('370100', '龙湖星耀', null)
    expect(request.mock.calls[0][0].url).toBe('/api/v1/platform/map/search?cityCode=370100&keyword=%E9%BE%99%E6%B9%96%E6%98%9F%E8%80%80')
    expect(primary.mapAvailable).toBe(true)
    expect(primary.places[0]).toMatchObject({
      name: '龙湖星耀广场',
      address: '历下区工业北路71号',
      source: '高德地图',
      point: { latitude: 36.6965, longitude: 117.1304 },
    })

    const fallback = await service.search('370500', '', null)
    expect(request.mock.calls[2][0].url).toBe('/api/v1/platform/map-places?cityCode=370500')
    expect(fallback.places[0]).toMatchObject({
      name: '东营科技园',
      source: '常用地点',
    })
  })
})
