export interface MpWechatAddress {
  recipientName: string
  phone: string
  provinceName: string
  cityName: string
  countyName: string
  detailInfo: string
  postalCode: string
}

type ChooseAddressResult = {
  userName?: unknown
  telNumber?: unknown
  provinceName?: unknown
  cityName?: unknown
  countyName?: unknown
  detailInfo?: unknown
  postalCode?: unknown
}

type ChooseAddressApi = (options: {
  success: (res: ChooseAddressResult) => void
  fail: (err: { errMsg?: unknown }) => void
}) => void

function getChooseAddressFn(): ChooseAddressApi | undefined {
  const uniRuntime = typeof uni === 'undefined' ? undefined : (uni as unknown as { chooseAddress?: ChooseAddressApi })
  if (typeof uniRuntime?.chooseAddress === 'function') {
    return uniRuntime.chooseAddress.bind(uniRuntime)
  }
  const wxRuntime = (globalThis as unknown as { wx?: { chooseAddress?: ChooseAddressApi } }).wx
  if (typeof wxRuntime?.chooseAddress === 'function') {
    return wxRuntime.chooseAddress.bind(wxRuntime)
  }
  return undefined
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Opens WeChat's official shipping address selector (`wx.chooseAddress` / `uni.chooseAddress`).
 * Returns `null` when the user cancels; throws `ADDRESS_PERMISSION_DENIED` on auth denial.
 */
export function chooseMpWechatAddress(): Promise<MpWechatAddress | null> {
  const chooseFn = getChooseAddressFn()
  if (!chooseFn) {
    return Promise.reject(new Error('ADDRESS_UNAVAILABLE'))
  }
  return new Promise((resolve, reject) => {
    try {
      chooseFn({
        success: (res) => {
          resolve({
            recipientName: str(res?.userName),
            phone: str(res?.telNumber),
            provinceName: str(res?.provinceName),
            cityName: str(res?.cityName),
            countyName: str(res?.countyName),
            detailInfo: str(res?.detailInfo),
            postalCode: str(res?.postalCode),
          })
        },
        fail: (err) => {
          const errMsg = typeof err?.errMsg === 'string' ? err.errMsg : ''
          if (/cancel/i.test(errMsg)) {
            resolve(null)
            return
          }
          if (/auth deny|authorize|privacy|permission/i.test(errMsg)) {
            reject(new Error('ADDRESS_PERMISSION_DENIED'))
            return
          }
          reject(new Error('ADDRESS_UNAVAILABLE'))
        },
      })
    } catch {
      reject(new Error('ADDRESS_UNAVAILABLE'))
    }
  })
}
