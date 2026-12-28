const TICKET_CACHE_PREFIX = 'mp:ticket:'

/**
 * Boosts screen brightness while a live QR code is visible on MP-WEIXIN.
 * Returns an idempotent restore callback.
 */
export function boostMpScreenBrightness(): () => void {
  let restored = false
  let previous: number | null = null
  let active = false

  // #ifdef MP-WEIXIN
  active = true
  if (typeof uni !== 'undefined' && typeof uni.getScreenBrightness === 'function') {
    uni.getScreenBrightness({
      success: (res) => {
        if (restored) return
        if (typeof res?.value === 'number' && Number.isFinite(res.value)) {
          previous = res.value
        }
        if (typeof uni.setScreenBrightness === 'function') {
          uni.setScreenBrightness({ value: 0.95 })
        }
      },
      fail: () => {
        if (!restored && typeof uni.setScreenBrightness === 'function') {
          uni.setScreenBrightness({ value: 0.95 })
        }
      },
    })
  }
  // #endif

  return () => {
    if (restored) return
    restored = true
    if (!active || previous === null) return
    if (typeof uni !== 'undefined' && typeof uni.setScreenBrightness === 'function') {
      uni.setScreenBrightness({ value: previous })
    }
  }
}

export interface MpPhoneCalendarInput {
  title: string
  startTimeSec: number
  endTimeSec?: number
  location?: string
  description?: string
}

type WeixinCalendarApi = {
  addPhoneCalendar?: (options: {
    title: string
    startTime: number
    endTime?: number
    location?: string
    description?: string
    alarm?: boolean
    alarmOffset?: number
    success?: () => void
    fail?: (err: { errMsg?: string }) => void
  }) => void
}

/**
 * Adds an activity/venue reminder to the user's phone calendar on MP-WEIXIN.
 */
export function addMpPhoneCalendar(input: MpPhoneCalendarInput): Promise<boolean> {
  const g = globalThis as unknown as { wx?: WeixinCalendarApi }
  const api = g.wx?.addPhoneCalendar ?? (typeof uni !== 'undefined' ? (uni as unknown as WeixinCalendarApi).addPhoneCalendar : undefined)
  if (typeof api !== 'function') {
    if (typeof uni !== 'undefined' && typeof uni.showToast === 'function') {
      uni.showToast({ title: '当前环境不支持写入日历', icon: 'none' })
    }
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    api({
      title: input.title,
      startTime: Math.floor(input.startTimeSec),
      ...(input.endTimeSec ? { endTime: Math.floor(input.endTimeSec) } : {}),
      ...(input.location ? { location: input.location } : {}),
      ...(input.description ? { description: input.description } : {}),
      alarm: true,
      alarmOffset: 3600,
      success: () => {
        if (typeof uni !== 'undefined' && typeof uni.showToast === 'function') {
          uni.showToast({ title: '已添加到手机日历', icon: 'success' })
        }
        resolve(true)
      },
      fail: (err) => {
        if (!/cancel/i.test(String(err?.errMsg ?? '')) && typeof uni !== 'undefined' && typeof uni.showToast === 'function') {
          uni.showToast({ title: '未添加日历提醒，请检查权限', icon: 'none' })
        }
        resolve(false)
      },
    })
  })
}

export function cacheMpTicketSnapshot<T>(key: string, value: T): void {
  const trimmed = key.trim()
  if (!trimmed) return
  try {
    if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
      uni.setStorageSync(`${TICKET_CACHE_PREFIX}${trimmed}`, value)
    }
  } catch {
    // Ignore storage quota errors.
  }
}

export function readMpTicketSnapshot<T>(key: string): T | null {
  const trimmed = key.trim()
  if (!trimmed) return null
  try {
    if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') return null
    const raw = uni.getStorageSync(`${TICKET_CACHE_PREFIX}${trimmed}`)
    return raw ? (raw as T) : null
  } catch {
    return null
  }
}
