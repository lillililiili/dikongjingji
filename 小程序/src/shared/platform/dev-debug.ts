type WxDevDebugRuntime = {
  setEnableDebug?: (options: { enableDebug: boolean }) => void
  getAccountInfoSync?: () => { miniProgram?: { envVersion?: string } }
  getDeviceInfo?: () => { platform?: string }
  getAppBaseInfo?: () => { enableDebug?: boolean }
}

const IPV4_API_BASE_PATTERN = /^https?:\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?(?:[/?#]|$)/i

function isValidIpv4(host: string): boolean {
  const octets = host.split('.')
  if (octets.length !== 4) return false
  return octets.every((octet) => {
    if (!/^\d{1,3}$/.test(octet) || (octet.length > 1 && octet.startsWith('0'))) return false
    const value = Number(octet)
    return value >= 0 && value <= 255
  })
}

export function isRawIpApiBaseUrl(baseUrl: string): boolean {
  const match = IPV4_API_BASE_PATTERN.exec(baseUrl.trim())
  return Boolean(match && isValidIpv4(match[1]))
}

/**
 * In WeChat Mini Program `develop` previews pointing at a raw IPv4 backend,
 * real phones block `wx.request` locally unless debug mode is enabled.
 * Never activates on `trial`/`release`, DevTools simulator, or normal domains.
 */
export function ensureMpDevelopDebugForIpApi(apiBaseUrl: string): boolean {
  if (!isRawIpApiBaseUrl(apiBaseUrl)) return false

  const wxRuntime = (globalThis as unknown as { wx?: WxDevDebugRuntime }).wx
  if (!wxRuntime || typeof wxRuntime.setEnableDebug !== 'function') return false

  try {
    const envVersion = wxRuntime.getAccountInfoSync?.()?.miniProgram?.envVersion
    if (envVersion !== 'develop') return false

    const platform = wxRuntime.getDeviceInfo?.()?.platform
    if (platform === 'devtools') return false

    if (wxRuntime.getAppBaseInfo?.()?.enableDebug === true) return false

    wxRuntime.setEnableDebug({ enableDebug: true })
    return true
  } catch {
    return false
  }
}
