import { getAllPagePaths, getAllPages } from '@/shared/test-utils/pages-config'
import { describe, expect, it, vi } from 'vitest'

import experienceRecordsHost from '../../../subpkg/mine/experience-records.vue?raw'
import mineSource from '../../../pages/mine/index.vue?raw'
import pagesJson from '../../../pages.json?raw'
import recordPageSource from '../presentation/trial/TrialPage.vue?raw'
import { normalizeInspectionReturnUrl } from '../../inspection/navigation/inspection-routes'
import {
  formatTrialRemaining,
  summariseTrial,
  trialRecordLine,
} from '../application/trial-view'
import { createExperienceRecordApi } from '../data/experience-record-api'
import type { ExperienceRecord } from '../domain/experience-record'
import {
  buildCourseTrialUrl,
  buildExperienceRecordsUrl,
  buildSoftwareTrialUrl,
} from '../navigation/experience-routes'

const SOFTWARE = 'b1000000-0000-4000-8000-000000000004'
const COURSE_TRIAL = 'b1000000-0000-4000-8000-000000000005'
const KIT = 'c2000000-0000-4000-8000-000000000101'

function trial(overrides: Partial<ExperienceRecord> = {}): ExperienceRecord {
  return {
    recordId: 't1',
    experience: {
      experienceId: SOFTWARE,
      type: 'SOFTWARE_TRIAL',
      title: '图形化编程软件试用',
      coverImage: null,
      productId: KIT,
    },
    status: 'ACTIVE',
    startedAt: '2026-11-03T06:02:00.000Z',
    endedAt: null,
    expiresAt: '2026-11-03T06:27:00.000Z',
    ...overrides,
  }
}

describe('online experience routes', () => {
  it('carries only stable ids', () => {
    expect(buildSoftwareTrialUrl('e')).toBe('/pages/experience/software-trial?experienceId=e')
    expect(buildCourseTrialUrl('e', 'r')).toBe('/pages/experience/course-trial?experienceId=e&recordId=r')
    expect(buildExperienceRecordsUrl()).toBe('/subpkg/mine/experience-records?tab=ALL')
  })

  it('can be returned to after signing in', () => {
    for (const url of [
      buildSoftwareTrialUrl('e', 'r'),
      buildCourseTrialUrl('e'),
      buildExperienceRecordsUrl('VENUE'),
    ]) {
      expect(normalizeInspectionReturnUrl(url)).toBe(url)
    }
  })

  it('keeps venue bookings on Mine and supports old record links without opening new trials', () => {
    for (const path of [
      'pages/experience/software-trial',
      'pages/experience/course-trial',
      'subpkg/mine/experience-records',
    ]) {
      expect(getAllPagePaths(JSON.parse(pagesJson))).toContain(path)
    }
    expect(mineSource).toContain('buildVenueBookingsUrl()')
    expect(mineSource).not.toContain('EXPERIENCE_RECORDS')
    expect(recordPageSource).toContain('experienceRecordApi.read(token, target)')
    expect(recordPageSource).not.toContain('startTrial(')
    expect(experienceRecordsHost).toContain('v-if="EXPERIENCE_PREVIEW_ENABLED && shown"')
  })
})

describe('experience record API (1.4.0)', () => {
  it('lists, starts and ends with the token', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ total: 0, hasMore: false, items: [] })
      .mockResolvedValue(trial())
    const api = createExperienceRecordApi(request)

    await api.list('token', { experienceId: SOFTWARE, page: 1, size: 1 })
    await api.startTrial('token', COURSE_TRIAL)
    await api.endTrial('token', 't 1')

    expect(request.mock.calls.map(([input]) => [input.method, input.url])).toEqual([
      ['GET', `/api/v1/experience/records?experienceId=${SOFTWARE}&page=1&size=1`],
      ['POST', '/api/v1/experience/trials'],
      ['POST', '/api/v1/experience/records/t%201/end'],
    ])
    expect(request.mock.calls[1][0].data).toEqual({ experienceId: COURSE_TRIAL })
  })

  it('reads offline software from the authenticated record snapshot', async () => {
    const request = vi.fn().mockResolvedValue(trial({ status: 'EXPIRED' }))
    const record = await createExperienceRecordApi(request).read('token', 't1')
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'GET', url: '/api/v1/experience/records/t1', headers: { Authorization: 'Bearer token' },
    }))
    expect(record).toMatchObject({ status: 'EXPIRED', experience: { experienceId: SOFTWARE, productId: KIT } })
  })
})

describe('what a trial says', () => {
  const now = new Date('2026-11-03T06:09:00.000Z').getTime()

  it('counts down in minutes, or in days for a course preview', () => {
    expect(formatTrialRemaining(25 * 60000)).toBe('剩余 25:00')
    expect(formatTrialRemaining(61_000)).toBe('剩余 01:01')
    expect(formatTrialRemaining(3 * 3600_000)).toBe('剩余 3 小时')
    expect(formatTrialRemaining(6.5 * 24 * 3600_000)).toBe('剩余 7 天')
    expect(formatTrialRemaining(24 * 3600_000)).toBe('剩余 1 天')
    expect(trialRecordLine(trial(), now)).toBe('历史计时 · 剩余 18:00')
  })

  it('says how it ended, in Beijing time', () => {
    const ended = summariseTrial(trial({ status: 'ENDED', endedAt: '2026-11-03T06:09:00.000Z' }), now)
    expect(ended).toEqual({ stage: 'ENDED', endLine: '11/03 14:09 · 你主动结束', lengthText: '7 分钟' })
    const expired = summariseTrial(trial({ status: 'EXPIRED' }), now)
    expect(expired).toEqual({ stage: 'EXPIRED', endLine: '11/03 14:27 · 到期自动结束', lengthText: '25 分钟' })
    expect(trialRecordLine(trial({ status: 'EXPIRED' }), now)).toBe('已到期')
    expect(trialRecordLine(trial({ status: 'ENDED', endedAt: '2026-11-03T06:09:00.000Z' }), now)).toBe('已结束 · 记录时长 7 分钟')
  })
})
