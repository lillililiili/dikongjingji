export interface MpPrivacySetting {
  needAuthorization: boolean
  privacyContractName: string
}

type WxPrivacyRuntime = {
  getPrivacySetting?: (options: {
    success: (res: { needAuthorization?: unknown; privacyContractName?: unknown }) => void
    fail: () => void
  }) => void
  openPrivacyContract?: (options: {
    success: () => void
    fail: () => void
  }) => void
}

function getWxPrivacyRuntime(): WxPrivacyRuntime | undefined {
  return (globalThis as unknown as { wx?: WxPrivacyRuntime }).wx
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
