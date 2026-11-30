// F18 / F19 (service flow 2.5.0, C3 and B2): the customer's input for moving a visit or returning a
// delivery. Only the shape of the input is checked here; whether the visit can still be moved
// (24 hours before it starts, no pending request) or returned is the server's decision.

export const RESCHEDULE_REASON_MAX = 200
export const REWORK_REASON_MAX = 500

export interface RescheduleRequestInput {
  requestedDate: string
  reason: string
  /** 原定日期（ISO 日期）；给了就不允许改到同一天。 */
  plannedDate?: string
  /** 上一次、下一次巡检的计划日期：服务端要求新日期落在两者之间（不含）。 */
  previousDate?: string
  nextDate?: string
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const monthDay = (isoDate: string) => isoDate.slice(5).replace('-', '/')

/** An ISO date (yyyy-MM-dd) moved by `days`. */
export function shiftIsoDate(isoDate: string, days: number): string {
  const date = new Date(isoDate + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** The planned dates of the visits just before and after this one, which bound a new date. */
export function neighbourPlannedDates(
  visits: ReadonlyArray<{ id: string; visitNo: number; plannedDate: string }>,
  visitId: string,
): { previousDate?: string; nextDate?: string } {
  const sorted = [...visits].sort((a, b) => a.visitNo - b.visitNo)
  const index = sorted.findIndex((visit) => visit.id === visitId)
  if (index < 0) return {}
  return { previousDate: sorted[index - 1]?.plannedDate, nextDate: sorted[index + 1]?.plannedDate }
}

/** Today's date in Beijing time (yyyy-MM-dd), shifted by `days`. */
export function beijingDateAfterDays(days: number, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + days * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(shifted)
}

/** The first problem with a reschedule request, or null when it can be sent. */
export function validateRescheduleRequest(
  input: RescheduleRequestInput,
  today: string,
): string | null {
  if (!ISO_DATE.test(input.requestedDate)) return '请选择新的巡检日期'
  if (input.requestedDate <= today) return '新日期要晚于今天'
  // 服务端对“改到原定那天”只回通用的 400（方案信息无效），这里先把话说清楚。
  if (input.plannedDate && input.requestedDate === input.plannedDate) return '新日期和原定日期相同，请换一天'
  // 同样只回通用的 400：几次巡检的先后不能打乱。
  if (input.previousDate && input.requestedDate <= input.previousDate) {
    return `新日期要晚于上一次巡检（${monthDay(input.previousDate)}）`
  }
  if (input.nextDate && input.requestedDate >= input.nextDate) {
    return `新日期要早于下一次巡检（${monthDay(input.nextDate)}）`
  }
  const reason = input.reason.trim()
  if (!reason) return '请填写改期原因'
  if (Array.from(reason).length > RESCHEDULE_REASON_MAX) return `改期原因最多 ${RESCHEDULE_REASON_MAX} 字`
  return null
}

/** The first problem with a rework reason, or null when it can be sent. */
export function validateReworkReason(reason: string): string | null {
  const trimmed = reason.trim()
  if (!trimmed) return '请写明需要整改的地方'
  if (Array.from(trimmed).length > REWORK_REASON_MAX) return `整改原因最多 ${REWORK_REASON_MAX} 字`
  return null
}

/** A message for a failed change command: the server's reason when it gave one. */
export function describeVisitChangeFailure(error: unknown, fallback: string): string {
  const { status, code, message } = (error ?? {}) as { status?: unknown; code?: unknown; message?: unknown }
  if (status === 412 || code === 'INS_VERSION_CONFLICT') return '这次巡检刚有变化，已为你刷新，请再试一次'
  if (typeof message === 'string' && message && status !== 0 && code !== 'NETWORK_ERROR') return message
  return fallback
}
