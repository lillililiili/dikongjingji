import { padTwo, toBeijingParts } from '../../../shared/time/beijing-time'

import type {
  CourseCard,
  CourseDetail,
  CourseEnrollment,
  CourseEnrollmentStatus,
  CourseLessonState,
  CourseMine,
  CoursePrice,
  CourseRefundBlock,
  CourseRefundStatus,
  CourseTopic,
} from '../domain/course'

// The words of the course pages, from the boards MallCourse, CourseFly, PdSkuCourseFly, CourseDetail
// and MyCourses. Server enums never reach the screen as they are.

export const COURSE_TOPIC_LABELS: Record<CourseTopic, string> = {
  DRONE: '无人机',
  ROBOT: '机器人',
  PROGRAMMING: '编程',
  CERTIFICATE: '考证',
}

export const COURSE_REFUND_NOTE = '支付后 7 天内，未开始学习付费课时，可在学习页申请全额退款。'

export function formatCourseAmount(amountMinor: number): string {
  // Some App WebViews ignore minimumFractionDigits in toLocaleString.
  const [yuan, cents] = (amountMinor / 100).toFixed(2).split('.')
  return `¥${Number(yuan).toLocaleString('zh-CN')}${cents === '00' ? '' : '.' + cents}`
}

export function formatCoursePrice(price: CoursePrice | null): string {
  return price ? formatCourseAmount(price.amountMinor) : '随商品附带'
}

export function courseCardUnit(card: CourseCard): string {
  return card.lessonCount ? `${card.lessonCount} 课时` : ''
}

export function courseAccountAction(mine: CourseMine | null) {
  if (mine?.status === 'ACTIVE' && mine.enrollmentId) {
    return { kind: 'learn', id: mine.enrollmentId, text: '去学习' } as const
  }
  if (mine?.status === 'PENDING_PAYMENT' && mine.tradeOrderId) {
    return { kind: 'pay', id: mine.tradeOrderId, text: '继续支付' } as const
  }
  return null
}

/** Labels only. Enrollment and playback permissions are still determined by the server. */
type LearningSummary = Pick<CourseEnrollment, 'status' | 'source' | 'lessonCount' | 'completedCount'>
  & Partial<Pick<CourseEnrollment, 'resume' | 'chapters'>>

export function courseAccessLabel(course: Pick<CourseEnrollment, 'status' | 'source'>): string {
  if (course.status !== 'ACTIVE') return COURSE_STATUS_LABELS[course.status]
  return course.source === 'BUNDLE' ? '商品赠课' : '已购课程'
}

export function hasLearningProgress(course: LearningSummary): boolean {
  return course.completedCount > 0
    || (course.resume?.no ?? 1) > 1
    || Boolean(course.chapters?.some((chapter) => chapter.lessons.some((lesson) => lesson.state !== 'NOT_STARTED')))
}

export function courseLearningAction(course: LearningSummary): string {
  if (course.status === 'PENDING_PAYMENT') return '继续支付'
  if (course.status !== 'ACTIVE') return '查看'
  if (course.lessonCount > 0 && course.completedCount >= course.lessonCount) return '回看'
  if (hasLearningProgress(course)) return '继续学习'
  return course.source === 'BUNDLE' ? '去学习' : '开始学习'
}

export function formatMinutes(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} 分钟`
}

/** “约 12 分钟” for one lesson, the board's 课时 line. */
export function formatLessonLength(seconds: number): string {
  return seconds < 60 ? `${seconds} 秒` : `约 ${formatMinutes(seconds)}`
}

export function averageLessonLength(lessonCount: number, totalDurationSeconds: number): string {
  if (!lessonCount || !totalDurationSeconds) return ''
  const seconds = Math.round(totalDurationSeconds / lessonCount)
  return seconds < 60 ? `${seconds} 秒` : formatMinutes(seconds)
}

export function formatValidity(validityDays: number | null): string {
  return validityDays ? `${validityDays} 天` : '长期有效'
}

/** A course can be sold separately, bundled with a product, or both. */
export function courseSummaryLine(detail: CourseDetail): string {
  return `录播课 · 共 ${detail.lessonCount} 课时 · ${detail.validityDays ? `有效期 ${detail.validityDays} 天` : '长期有效'}`
}

export function courseOpeningLine(detail: CourseDetail): string {
  if (!detail.price) return '商品订单完成后开通'
  return detail.purchasable ? '支付后立即开通' : '暂未开放购买'
}

/** 参数: what the server knows as fields first, then the course's own extra rows. */
export function courseSpecRows(detail: CourseDetail): { label: string; value: string }[] {
  const length = averageLessonLength(detail.lessonCount, detail.totalDurationSeconds)
  return [
    { label: '形式', value: '录播 · 线上' },
    { label: '课时', value: length ? `${detail.lessonCount} 节 · 每节约 ${length}` : `${detail.lessonCount} 节` },
    ...(detail.ageNote ? [{ label: '适合', value: detail.ageNote }] : []),
    { label: '有效期', value: formatValidity(detail.validityDays) },
    ...(detail.instructor ? [{ label: '讲师', value: [detail.instructor.name, detail.instructor.title].filter(Boolean).join(' · ') }] : []),
    ...detail.extraSpecs,
  ]
}

export const COURSE_STATUS_LABELS: Record<CourseEnrollmentStatus, string> = {
  PENDING_PAYMENT: '待支付',
  ACTIVE: '学习中',
  EXPIRED: '已过期',
  CLOSED: '已关闭',
  REFUNDED: '已退款',
}

export const LESSON_STATE_LABELS: Record<CourseLessonState, string> = {
  NOT_STARTED: '未开始',
  STARTED: '学习中',
  COMPLETED: '已学完',
}

export const REFUND_STATUS_LABELS: Record<CourseRefundStatus, string> = {
  REQUESTED: '退款处理中',
  PROCESSING: '退款处理中',
  SUCCEEDED: '已原路退回',
  CLOSED: '退款关闭，请联系客服',
  ABNORMAL: '退款异常，请联系客服',
}

/** Why the course cannot be refunded online, in the learning page's words. */
export const REFUND_BLOCK_TEXTS: Record<CourseRefundBlock, string> = {
  BUNDLED: '赠课随原商品订单处理售后，不能单独退款。',
  NOT_ACTIVE: '课程没有开通，不能退款',
  STARTED: '已开始学习付费课时，不能在线退款；如有问题请联系客服',
  WINDOW_PASSED: '付款已超过 7 天，不能在线退款；如有问题请联系客服',
}

/** MM/DD HH:mm in Beijing time. */
export function formatCourseTime(iso: string | null): string {
  if (!iso) return ''
  const parts = toBeijingParts(new Date(iso))
  return `${padTwo(parts.month)}/${padTwo(parts.day)} ${padTwo(parts.hour)}:${padTwo(parts.minute)}`
}

/** YYYY/MM/DD in Beijing time. */
export function formatCourseDate(iso: string | null): string {
  if (!iso) return ''
  const parts = toBeijingParts(new Date(iso))
  return `${parts.year}/${padTwo(parts.month)}/${padTwo(parts.day)}`
}

/** 有效期 row: 长期有效, or the last day it can be watched. */
export function formatExpiry(enrollment: Pick<CourseEnrollment, 'expiresAt' | 'status'>): string {
  if (!enrollment.expiresAt) return '长期有效'
  return `${formatCourseDate(enrollment.expiresAt)} 前${enrollment.status === 'EXPIRED' ? '（已过期）' : ''}`
}

/** 第 3 课 · 连接编程环境, the next lesson on a 我的课程 card. */
export function formatResume(resume: { no: number; title: string } | null): string {
  return resume ? `第 ${resume.no} 课 · ${resume.title}` : '已学完全部课时'
}

/** The bars of the progress strip, one per lesson, lit for the lessons already learned. */
export function progressSegments(total: number, done: number): boolean[] {
  return Array.from({ length: total }, (_, index) => index < done)
}
