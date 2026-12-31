import { reactive } from 'vue'

export interface MpPrivacySetting {
  needAuthorization: boolean
  privacyContractName: string
}

export interface MpPrivacyAuthorizationDecision {
  buttonId?: string
  event: 'agree' | 'disagree' | 'exposureAuthorization'
}

type MpPrivacyResolve = (decision: MpPrivacyAuthorizationDecision) => void

type WxPrivacyRuntime = {
  getPrivacySetting?: (options: {
    success: (res: { needAuthorization?: unknown; privacyContractName?: unknown }) => void
    fail: () => void
  }) => void
  openPrivacyContract?: (options: {
    success: () => void
    fail: () => void
  }) => void
  onNeedPrivacyAuthorization?: (
    callback: (resolve: MpPrivacyResolve, eventInfo?: { referrer?: unknown }) => void,
  ) => void
}

function getWxPrivacyRuntime(): WxPrivacyRuntime | undefined {
  return (globalThis as unknown as { wx?: WxPrivacyRuntime }).wx
}

export const mpPrivacyPromptState = reactive({
  visible: false,
  contractName: '汇智地空小程序隐私保护指引',
  referrer: '',
})

const pendingResolvers: MpPrivacyResolve[] = []
const hostStack: string[] = []
let listenerInstalled = false

function setActiveHost(): string | null {
  return hostStack.length > 0 ? hostStack[hostStack.length - 1] : null
}

/**
 * Registers a privacy modal host so at most one mounted host renders the popup at any time.
 */
export function registerMpPrivacyHost(id: string): void {
  const existing = hostStack.indexOf(id)
  if (existing >= 0) hostStack.splice(existing, 1)
  hostStack.push(id)
}

export function unregisterMpPrivacyHost(id: string): void {
  const idx = hostStack.indexOf(id)
  if (idx >= 0) hostStack.splice(idx, 1)
}

export function isActiveMpPrivacyHost(id: string): boolean {
  return setActiveHost() === id
}

/**
 * Queries WeChat's official privacy authorization status (`wx.getPrivacySetting`).
 */
export function checkMpPrivacySetting(): Promise<MpPrivacySetting> {
  const wxRuntime = getWxPrivacyRuntime()
  if (typeof wxRuntime?.getPrivacySetting !== 'function') {
    return Promise.resolve({ needAuthorization: false, privacyContractName: '' })
  }
  return new Promise((resolve) => {
    try {
      wxRuntime.getPrivacySetting!({
        success: (res) => {
          resolve({
            needAuthorization: res?.needAuthorization === true,
            privacyContractName: typeof res?.privacyContractName === 'string' ? res.privacyContractName : '',
          })
        },
        fail: () => resolve({ needAuthorization: false, privacyContractName: '' }),
      })
    } catch {
      resolve({ needAuthorization: false, privacyContractName: '' })
    }
  })
}

/**
 * Opens WeChat's official hosted User Privacy Protection Guidelines (`wx.openPrivacyContract`).
 */
export function openMpPrivacyContract(): Promise<boolean> {
  const wxRuntime = getWxPrivacyRuntime()
  if (typeof wxRuntime?.openPrivacyContract !== 'function') {
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    try {
      wxRuntime.openPrivacyContract!({
        success: () => resolve(true),
        fail: () => resolve(false),
      })
    } catch {
      resolve(false)
    }
  })
}

function flushResolvers(decision: MpPrivacyAuthorizationDecision): void {
  const callbacks = pendingResolvers.splice(0, pendingResolvers.length)
  mpPrivacyPromptState.visible = false
  mpPrivacyPromptState.referrer = ''
  for (const resolve of callbacks) {
    try {
      resolve(decision)
    } catch {
      // One failing caller must not block remaining queued privacy requests.
    }
  }
}

/**
 * Installs WeChat's global `wx.onNeedPrivacyAuthorization` listener once per runtime.
 * Concurrent privacy-gated API calls share one popup and resolve together when the user responds.
 */
export function installMpPrivacyAuthorizationListener(): boolean {
  if (listenerInstalled) return true
  const wxRuntime = getWxPrivacyRuntime()
  if (typeof wxRuntime?.onNeedPrivacyAuthorization !== 'function') return false
  try {
    wxRuntime.onNeedPrivacyAuthorization((resolve, eventInfo) => {
      pendingResolvers.push(resolve)
      if (typeof eventInfo?.referrer === 'string' && eventInfo.referrer.trim()) {
        mpPrivacyPromptState.referrer = eventInfo.referrer.trim()
      }
      mpPrivacyPromptState.visible = true
      void checkMpPrivacySetting().then((setting) => {
        if (setting.privacyContractName.trim()) {
          mpPrivacyPromptState.contractName = setting.privacyContractName.trim()
        }
      })
    })
    listenerInstalled = true
    return true
  } catch {
    return false
  }
}

export function agreeMpPrivacyAuthorization(buttonId = 'mp-privacy-agree-btn'): void {
  flushResolvers({ buttonId, event: 'agree' })
}

export function disagreeMpPrivacyAuthorization(): void {
  flushResolvers({ event: 'disagree' })
}

export function resetMpPrivacyAuthorizationForTests(): void {
  pendingResolvers.length = 0
  hostStack.length = 0
  listenerInstalled = false
  mpPrivacyPromptState.visible = false
  mpPrivacyPromptState.contractName = '汇智地空小程序隐私保护指引'
  mpPrivacyPromptState.referrer = ''
}
