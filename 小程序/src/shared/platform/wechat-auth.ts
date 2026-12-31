export type WechatPhoneEventResult =
  | { ok: true; phoneCode: string }
  | { ok: false; reason: 'CANCELLED' | 'NO_PERMISSION' | 'FAILED' }

type LoginApiResult = { code?: unknown }
type LoginApiFn = (options: {
  provider?: 'weixin'
  timeout?: number
  success: (res: LoginApiResult) => void
  fail: () => void
}) => void

declare const wx: { login?: LoginApiFn } | undefined

const DEFAULT_LOGIN_TIMEOUT_MS = 10_000

/**
 * Requests a temporary WeChat login code via `uni.login({ provider: 'weixin' })`
 * (falling back to `wx.login` when needed).
 */
export function obtainWechatLoginCode(timeoutMs = DEFAULT_LOGIN_TIMEOUT_MS): Promise<string> {
  const uniRuntime = typeof uni === 'undefined' ? undefined : (uni as unknown as { login?: LoginApiFn })
  const bareWx = typeof wx === 'undefined' ? undefined : wx
  const globalWx = (globalThis as unknown as { wx?: { login?: LoginApiFn } }).wx
  const loginFn = typeof uniRuntime?.login === 'function'
    ? uniRuntime.login.bind(uniRuntime)
    : typeof bareWx?.login === 'function'
      ? bareWx.login.bind(bareWx)
      : typeof globalWx?.login === 'function'
        ? globalWx.login.bind(globalWx)
        : undefined

  if (!loginFn) {
    return Promise.reject(new Error('WECHAT_LOGIN_UNAVAILABLE'))
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (cb: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      cb()
    }
    const timer = setTimeout(() => finish(() => reject(new Error('WECHAT_LOGIN_TIMEOUT'))), timeoutMs)
    try {
      loginFn({
        provider: 'weixin',
        timeout: timeoutMs,
        success: (res) => {
          const code = typeof res?.code === 'string' ? res.code.trim() : ''
          if (!code) {
            finish(() => reject(new Error('WECHAT_LOGIN_FAILED')))
            return
          }
          finish(() => resolve(code))
        },
        fail: () => finish(() => reject(new Error('WECHAT_LOGIN_FAILED'))),
      })
    } catch {
      finish(() => reject(new Error('WECHAT_LOGIN_FAILED')))
    }
  })
}

/**
 * Parses the payload returned by `<button open-type="getPhoneNumber|agreePrivacyAuthorization" @getphonenumber="...">`.
 */
export function parseWechatPhoneNumberEvent(event: unknown): WechatPhoneEventResult {
  const detail = (event as { detail?: { code?: unknown; errMsg?: unknown; errno?: unknown } } | null)?.detail
  const code = typeof detail?.code === 'string' ? detail.code.trim() : ''
  if (code) {
    return { ok: true, phoneCode: code }
  }
  const errno = typeof detail?.errno === 'number' ? detail.errno : undefined
  if (errno === 1400001) {
    return { ok: false, reason: 'NO_PERMISSION' }
  }
  if (errno === 104) {
    return { ok: false, reason: 'CANCELLED' }
  }
  const errMsg = typeof detail?.errMsg === 'string' ? detail.errMsg : ''
  if (/deny|cancel/i.test(errMsg)) {
    return { ok: false, reason: 'CANCELLED' }
  }
  if (/no permission|quota|not authorized|invalid|ban/i.test(errMsg) || !code) {
    return { ok: false, reason: 'NO_PERMISSION' }
  }
  return { ok: false, reason: 'FAILED' }
}
