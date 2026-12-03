import type { FormItemRule, FormRules } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

import { useSessionStore } from '@/core/auth/session'
import type { ApiClient } from '@/core/http/api-client'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'
import { createCheckinVerificationApi } from '@/core/ops/checkin-api'
import { createMediaApi } from '@/core/ops/media-api'
import { firstError } from '@/core/ui/form-rules'

import {
  createActivityApi,
  createProviderActivityEnrollmentApi,
  emptyActivityForm,
  PROVIDER_ACTIVITY_BASE,
} from './activity/activity-api'
import { activityRules } from './activity/activity-rules'
import { createCourseApi, emptyCreateForm, PROVIDER_COURSE_BASE } from './course/course-api'
import { courseRules, createRules } from './course/course-rules'
import { createInspectionCatalogApi, PROVIDER_INSPECTION_BASE } from './inspection-catalog/inspection-catalog-api'
import { serviceRulesFor } from './inspection-catalog/inspection-catalog-rules'
import { createProServiceApi, PROVIDER_PROSERVICE_BASE } from './proservice/proservice-api'
import { proServiceRulesFor } from './proservice/proservice-rules'
import {
  createProviderVenueBookingApi,
  createVenueApi,
  PROVIDER_VENUE_BASE,
} from './venue/venue-api'
import { emptyVenueDraft, venueRulesFor } from './venue/venue-rules'

function fakeHttp() {
  const calls: Array<{ method: string, path: string, query?: unknown, body?: unknown }> = []
  const http = {
    request: vi.fn(async (method: string, path: string, options?: { query?: unknown, body?: unknown }) => {
      calls.push({ method, path, query: options?.query, body: options?.body })
      return {}
    }),
    get: vi.fn(async (path: string, query?: unknown) => {
      calls.push({ method: 'GET', path, query })
      return {}
    }),
    post: vi.fn(async (path: string, body?: unknown) => {
      calls.push({ method: 'POST', path, body })
      return {}
    }),
    put: vi.fn(async (path: string, body?: unknown) => {
      calls.push({ method: 'PUT', path, body })
      return {}
    }),
    delete: vi.fn(async (path: string, options?: { query?: unknown }) => {
      calls.push({ method: 'DELETE', path, query: options?.query })
    }),
    download: vi.fn(),
  }
  return { http: http as unknown as ApiClient, calls }
}

function rulesOf(rules: FormRules, field: string): FormItemRule[] {
  const value = rules[field]
  return (Array.isArray(value) ? value : value ? [value] : []) as FormItemRule[]
}

describe('商家工作台五类供给接口与核销', () => {
  it('五类供给列表与预约、报名、网页核销均走 /api/v1/provider/* 与核销接口', async () => {
    const { http, calls } = fakeHttp()

    await createVenueApi(http, PROVIDER_VENUE_BASE).list({ keyword: '', cityCode: '', status: '' }, 1, 20)
    await createProviderVenueBookingApi(http).list({ venueId: 'v1', status: 'CONFIRMED', keyword: ' VEN-1 ' }, 1, 20)
    await createCourseApi(http, PROVIDER_COURSE_BASE).create({ ...emptyCreateForm(), title: '航拍课' })
    await createInspectionCatalogApi(http, PROVIDER_INSPECTION_BASE).categories()
    await createInspectionCatalogApi(http, PROVIDER_INSPECTION_BASE).list({ keyword: '', categoryCode: '', status: '' }, 1, 20)
    await createProServiceApi(http, PROVIDER_PROSERVICE_BASE).list({ keyword: '', type: '', status: '' }, 1, 20)
    await createActivityApi(http, PROVIDER_ACTIVITY_BASE).create({
      ...emptyActivityForm(),
      title: '青少年无人机赛',
      cityCode: '370500',
      venueName: '体育馆',
      venueAddress: '1号',
    })
    await createProviderActivityEnrollmentApi(http).list({ activityId: 'a1', status: 'ACTIVE', keyword: ' ACT-1 ' }, 1, 20)
    await createCheckinVerificationApi(http).verify(' VEN-ABCD1234 ', 'VENUE', 's-1')

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /api/v1/provider/venues',
      'GET /api/v1/provider/venue-bookings',
      'POST /api/v1/provider/courses',
      'GET /api/v1/provider/inspection/categories',
      'GET /api/v1/provider/inspection/services',
      'GET /api/v1/provider/pro-services',
      'POST /api/v1/provider/activities',
      'GET /api/v1/provider/activity-enrollments',
      'POST /api/v1/checkin-workbench/verifications',
    ])
    expect(calls[2]!.body).toMatchObject({ organizationId: null, title: '航拍课' })
    expect(calls[6]!.body).toMatchObject({ organizerId: null, title: '青少年无人机赛' })
    expect(calls[8]!.body).toEqual({ code: 'VEN-ABCD1234', method: 'MANUAL', sessionKind: 'VENUE', sessionId: 's-1' })
  })

  it('merchant 模式下不校验机构选择项，平台运营模式仍强制必填', async () => {
    expect(venueRulesFor(true).operatorId).toBeUndefined()
    expect(await firstError(venueRulesFor(false).operatorId!, '')).toBe('请填写运营机构')

    const courseCreate = emptyCreateForm()
    expect(createRules(() => courseCreate, true).organizationId).toBeUndefined()
    expect(courseRules('ONLINE', () => null, true).organizationId).toBeUndefined()
    expect(await firstError(rulesOf(courseRules('ONLINE', () => null, false), 'organizationId'), '')).toBe('请填写开课机构')

    expect(serviceRulesFor(true).providerId).toBeUndefined()
    expect(proServiceRulesFor(true).providerId).toBeUndefined()

    const activityDraft = emptyActivityForm()
    expect(activityRules(() => activityDraft, () => null, true).organizerId).toBeUndefined()
    expect(await firstError(rulesOf(activityRules(() => activityDraft, () => null, false), 'organizerId'), '')).toBe('请填写主办机构')
  })

  it('素材上传接口按当前会话角色自动切换 /api/v1/provider/media 与 /api/v1/ops/media', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const session = useSessionStore(pinia)
    const { http, calls } = fakeHttp()

    session.account = {
      displayName: '商家操作员',
      organizationName: '示例机构',
      organizationType: 'PROVIDER',
      roles: ['PROVIDER_OPERATOR'],
    }
    const providerMedia = createMediaApi(http)
    await providerMedia.upload(new Blob(['video'], { type: 'video/mp4' }), 'lesson.mp4')
    expect(calls[0]!.path).toBe('/api/v1/provider/media')

    session.account = {
      displayName: '平台运营',
      organizationName: '平台',
      organizationType: 'PLATFORM',
      roles: ['PLATFORM_OPERATOR'],
    }
    const opsMedia = createMediaApi(http)
    await opsMedia.upload(new Blob(['img'], { type: 'image/png' }), 'cover.png')
    expect(calls[1]!.path).toBe('/api/v1/ops/media')

    const dummyVenue = emptyVenueDraft()
    expect(dummyVenue.operatorId).toBe('')
    expect(errorMessage(new ApiRequestError(409, 'CHECKIN_REPEATED', 'repeated', null))).toContain('已经核销过')
  })
})
