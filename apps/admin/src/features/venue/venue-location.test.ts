import { describe, expect, it } from 'vitest'

import { venueBody, type OpsVenueDetail } from './venue-api'
import { applyVenuePlace, changeVenueLocationField, emptyVenueDraft, venueDraftOf } from './venue-rules'

const southGate = {
  name: '园区南门',
  address: '北一路 124 号',
  point: { cityCode: '370500', longitude: 118.544, latitude: 37.426 },
}

function savedVenue() {
  return {
    ...emptyVenueDraft(), name: '机器人体验馆', cityCode: southGate.point.cityCode, address: southGate.address,
    meetingPoint: southGate.point, locationName: southGate.name, arrivalNote: '进门后向右转',
  }
}

describe('场馆导航资料', () => {
  it('读取旧场馆时保留原址，读取已选点场馆时保留入口和到达说明', () => {
    const legacy: OpsVenueDetail = {
      ...savedVenue(), venueId: 'v', operatorName: '运营中心', cityName: '东营市',
      openingNote: null, status: 'PUBLISHED', publishedAt: null, projects: [], devices: [],
      publishMissing: [], updatedAt: '2026-12-09T01:00:00Z', version: 1,
    }
    delete legacy.locationName
    delete legacy.arrivalNote
    delete legacy.meetingPoint
    expect(venueDraftOf(legacy)).toMatchObject({
      address: southGate.address, locationName: '', arrivalNote: '', meetingPoint: null,
    })
    const updated = venueDraftOf({ ...legacy, ...savedVenue() })
    expect(venueBody(updated, 2)).toMatchObject({
      name: '机器人体验馆', address: southGate.address, locationName: southGate.name,
      meetingPoint: southGate.point, arrivalNote: '进门后向右转', version: 2,
    })
  })

  it('地点名称不会覆盖场馆名称，移动标记后清除原入口的到达说明', () => {
    const form = savedVenue()
    applyVenuePlace(form, southGate)
    expect(form.arrivalNote).toBe('进门后向右转')
    const northGate = { ...southGate, name: '园区北门', point: { ...southGate.point, latitude: 37.427 } }
    applyVenuePlace(form, northGate)
    expect(venueBody(form, null)).toMatchObject({ name: '机器人体验馆', address: southGate.address,
      locationName: northGate.name, meetingPoint: northGate.point, arrivalNote: '' })
  })

  it('手改旧地址或切换城市会明确清空原导航点与说明', () => {
    const form = savedVenue()
    changeVenueLocationField(form, 'address', ' ' + southGate.address)
    expect(form.meetingPoint).toEqual(southGate.point)
    changeVenueLocationField(form, 'address', '新街 10 号')
    expect(venueBody(form, 3)).toMatchObject({
      address: '新街 10 号', locationName: '', arrivalNote: '', meetingPoint: null,
    })
    applyVenuePlace(form, southGate)
    changeVenueLocationField(form, 'cityCode', '370100')
    expect(form).toMatchObject({ cityCode: '370100', address: '', meetingPoint: null, locationName: '', arrivalNote: '' })
  })

  it('手改地点名称使原选点失效，仍保留场馆名称和文字地址', () => {
    const form = savedVenue()
    changeVenueLocationField(form, 'locationName', '南门岗亭')
    expect(form).toMatchObject({
      name: '机器人体验馆', address: southGate.address, locationName: '南门岗亭', meetingPoint: null, arrivalNote: '',
    })
  })
})
