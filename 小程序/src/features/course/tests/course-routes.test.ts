import { getAllPagePaths, getAllPages } from '@/shared/test-utils/pages-config'
import { describe, expect, it } from 'vitest'

import pagesJson from '../../../pages.json?raw'
import mallChannelSource from '../../mall/presentation/channel/MallChannel.vue?raw'
import mineSource from '../../../pages/mine/index.vue?raw'
import legacyTrialSource from '../../../pages/experience/course-trial.vue?raw'
import courseDetailSource from '../presentation/detail/CourseDetailPage.vue?raw'
import { normalizeInspectionReturnUrl } from '../../inspection/navigation/inspection-routes'
import { moduleFlagExpression } from '../../../app-shell/release/feature-flags'
import flagSource from '../application/course-preview.ts?raw'
import {
  buildCourseDetailUrl,
  buildCourseLearnUrl,
  buildCourseTrialUrl,
  buildMyCoursesUrl,
  parseCourseBucket,
  parseCourseId,
  parseTrialLessonId,
  parseTrialTarget,
  wantsToBuy,
} from '../navigation/course-routes'

const COURSE = 'd7c00000-0000-4000-8000-000000000001'
const ENROLLMENT = 'd7c90000-0000-4000-8000-000000000001'
const EXPERIENCE = 'b1000000-0000-4000-8000-000000000005'

describe('course routes', () => {

  it('carry only stable ids', () => {
    expect(buildCourseDetailUrl(COURSE)).toBe(`/pages/course/detail?courseId=${COURSE}`)
    expect(buildCourseDetailUrl(COURSE, { buy: true })).toBe(`/pages/course/detail?courseId=${COURSE}&buy=1`)
    expect(buildCourseLearnUrl(ENROLLMENT)).toBe(`/pages/course/learn?enrollmentId=${ENROLLMENT}`)
    expect(buildCourseTrialUrl({ experienceItemId: EXPERIENCE })).toBe(`/pages/course/trial?experienceItemId=${EXPERIENCE}`)
    expect(buildMyCoursesUrl()).toBe('/subpkg/mine/courses')
    expect(buildMyCoursesUrl('FINISHED')).toBe('/subpkg/mine/courses?bucket=FINISHED')
  })

  it('keeps a selected trial lesson separate from the course request', () => {
    const lessonId = 'd7c10000-0000-4000-8000-000000000002'
    expect(buildCourseTrialUrl({ courseId: COURSE }, lessonId)).toBe(`/pages/course/trial?courseId=${COURSE}&lessonId=${lessonId}`)
    expect(buildCourseTrialUrl({ courseId: COURSE }, 'invalid')).toBe(`/pages/course/trial?courseId=${COURSE}`)
    expect(parseTrialTarget({ courseId: COURSE, lessonId })).toEqual({ courseId: COURSE })
    expect(parseTrialLessonId({ lessonId })).toBe(lessonId)
    expect(parseTrialLessonId({ lessonId: '%xx' })).toBeNull()
  })

  it('read back only well-formed ids', () => {
    expect(parseCourseId({ courseId: COURSE })).toBe(COURSE)
    expect(parseCourseId({ courseId: 'nope' })).toBeNull()
    expect(parseTrialTarget({ experienceItemId: EXPERIENCE })).toEqual({ experienceItemId: EXPERIENCE })
    expect(parseTrialTarget({})).toBeNull()
    expect(parseCourseBucket({ bucket: 'LEARNING' })).toBe('LEARNING')
    expect(parseCourseBucket({ bucket: 'X' })).toBe('ALL')
    expect(wantsToBuy({ buy: '1' })).toBe(true)
  })

  it('are pages and come back after signing in', () => {
    for (const path of ['pages/course/detail', 'pages/course/learn', 'pages/course/trial', 'subpkg/mine/courses']) {
      expect(getAllPagePaths(JSON.parse(pagesJson))).toContain(path)
    }
    expect(normalizeInspectionReturnUrl(buildCourseDetailUrl(COURSE, { buy: true }))).toBe(buildCourseDetailUrl(COURSE, { buy: true }))
    expect(normalizeInspectionReturnUrl(buildCourseLearnUrl(ENROLLMENT))).toBe(buildCourseLearnUrl(ENROLLMENT))
    expect(normalizeInspectionReturnUrl(buildMyCoursesUrl())).toBe(buildMyCoursesUrl())
  })

  it('stay behind the COURSE release switch everywhere they are entered', () => {
    expect(flagSource.replace(/\r\n/g, '\n')).toContain(`export const COURSE_PREVIEW_ENABLED = ${moduleFlagExpression('COURSE')}\n`)
    expect(mallChannelSource).toContain("COURSE_PREVIEW_ENABLED && selectedCategory.value === 'COURSE'")
    expect(mineSource).toContain("COURSE_PREVIEW_ENABLED ? [{ code: 'MY_COURSES', title: '我的课程' }]")
    expect(legacyTrialSource).toContain('if (!COURSE_PREVIEW_ENABLED')
    expect(legacyTrialSource).toContain('buildCoursePlaybackUrl({ experienceItemId: experienceId.value })')
    expect(courseDetailSource).toContain('免费试听')
  })
})
