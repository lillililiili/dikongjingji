const BEIJING_DATE_TIME_SECONDS = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

const BEIJING_DATE = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export type DatePreset = 'TODAY' | 'DAYS_7' | 'DAYS_30' | 'CUSTOM'

export function formatBeijingDate(date: Date = new Date()): string {
  const parts = Object.fromEntries(BEIJING_DATE.formatToParts(date).map((p) => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

export function presetDateRange(preset: Exclude<DatePreset, 'CUSTOM'>, now: Date = new Date()): [string, string] {
  const end = formatBeijingDate(now)
  if (preset === 'TODAY') {
    return [end, end]
  }
  const daysBack = preset === 'DAYS_7' ? 6 : 29
  const startMs = now.getTime() - daysBack * 24 * 3600 * 1000
  return [formatBeijingDate(new Date(startMs)), end]
}

export function formatPickerCellDate(cell: Date): string {
  const y = cell.getFullYear()
  const m = String(cell.getMonth() + 1).padStart(2, '0')
  const d = String(cell.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function applyStartDateChange(
  current: readonly [string, string],
  nextStart: string | null,
): [string, string] | null {
  if (!nextStart) return null
  const end = nextStart > current[1] ? nextStart : current[1]
  return [nextStart, end]
}

export function applyEndDateChange(
  current: readonly [string, string],
  nextEnd: string | null,
): [string, string] | null {
  if (!nextEnd) return null
  const start = nextEnd < current[0] ? nextEnd : current[0]
  return [start, nextEnd]
}

/** 精确到秒的时长格式化：0秒 / 45秒 / 12分05秒 / 3小时08分15秒 */
export function formatDurationSeconds(rawSeconds: number | null | undefined): string {
  if (rawSeconds === null || rawSeconds === undefined || !Number.isFinite(rawSeconds) || rawSeconds <= 0) {
    return '0秒'
  }
  const total = Math.floor(rawSeconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) {
    return `${hours}小时${String(minutes).padStart(2, '0')}分${String(seconds).padStart(2, '0')}秒`
  }
  if (minutes > 0) {
    return `${minutes}分${String(seconds).padStart(2, '0')}秒`
  }
  return `${seconds}秒`
}

/** 北京时间精确到秒（YYYY-MM-DD HH:mm:ss），用于上下线时间点流水。 */
export function formatDateTimeSeconds(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const parts = Object.fromEntries(
    BEIJING_DATE_TIME_SECONDS.formatToParts(date).map((part) => [part.type, part.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`
}

export const TERMINAL_LABELS: Record<string, string> = {
  CUSTOMER_ANDROID: '客户 App (Android)',
  CUSTOMER_IOS: '客户 App (iOS)',
  CUSTOMER_H5: '客户 H5',
  ADMIN_WEB: 'Web 工作台',
  PILOT_ANDROID: '飞手 App (Android)',
  PILOT_IOS: '飞手 App (iOS)',
  PILOT_H5: '飞手 H5',
}

export const END_REASON_LABELS: Record<string, string> = {
  FOREGROUND_LEAVE: '切后台 / 关闭页面',
  IDLE_TIMEOUT: '无操作满 5 分钟离线',
  LOGOUT: '退出登录',
  IDENTITY_SWITCH: '切换身份',
  SESSION_REVOKED: '会话失效或停用',
  HEARTBEAT_EXPIRED: '连接中断',
}

export function terminalLabel(code: string): string {
  return TERMINAL_LABELS[code] ?? code
}

export function endReasonLabel(status: string, reason: string | null): string {
  if (status === 'OPEN') return '当前在线'
  if (!reason) return '已离线'
  return END_REASON_LABELS[reason] ?? reason
}
