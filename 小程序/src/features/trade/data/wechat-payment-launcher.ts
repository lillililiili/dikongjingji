import type { PaymentLaunchOutcome, PaymentLauncherPort } from '../application/payment-launcher'
import type { WechatAppCall, WechatJsapiCall } from '../domain/trade-order'

// The `orderInfo` that uni.requestPayment takes for WeChat Pay on Android and iOS
// (uniapp.dcloud.net.cn/api/plugins/payment.html): an object with all-lowercase keys and the
// timestamp in seconds as a number. The values are the server's, untouched; the signature covers
// the digits of the timestamp, so turning the string into a number does not change it.
export interface WechatAppOrderInfo {
  appid: string
  partnerid: string
  prepayid: string
  package: string
  noncestr: string
  timestamp: number
  sign: string
}

export interface WechatJsapiRequestParams {
  timeStamp: string
  nonceStr: string
  package: string
  signType: 'RSA' | 'MD5' | 'HMAC-SHA256'
  paySign: string
}

export function toWechatAppOrderInfo(appCall: WechatAppCall): WechatAppOrderInfo {
  return {
    appid: appCall.appId,
    partnerid: appCall.partnerId,
    prepayid: appCall.prepayId,
    package: appCall.packageValue,
    noncestr: appCall.nonceStr,
    timestamp: Number(appCall.timeStamp),
    sign: appCall.sign,
  }
}

export function toWechatJsapiRequestParams(jsapiCall: WechatJsapiCall): WechatJsapiRequestParams {
  return {
    timeStamp: jsapiCall.timeStamp,
    nonceStr: jsapiCall.nonceStr,
    package: jsapiCall.packageValue,
    signType: jsapiCall.signType,
    paySign: jsapiCall.paySign,
  }
}

type RequestPayment = (options: {
  provider: 'wxpay'
  orderInfo: WechatAppOrderInfo
  success: () => void
  fail: (error: { errMsg?: string }) => void
}) => void

type RequestJsapiPayment = (options: WechatJsapiRequestParams & {
  provider?: 'wxpay'
  success: () => void
  fail: (error: { errMsg?: string; errno?: number }) => void
}) => void

declare const wx: { requestPayment?: RequestJsapiPayment } | undefined

let lastLaunchError: string | null = null

export function getLastWechatPaymentError(): string | null {
  return lastLaunchError
}

function formatPaymentError(error: { errMsg?: string; errno?: number } | undefined): string {
  const parts: string[] = []
  if (typeof error?.errno === 'number') parts.push(`errno ${error.errno}`)
  if (typeof error?.errMsg === 'string' && error.errMsg.trim()) parts.push(error.errMsg.trim())
  return parts.join(': ') || 'unknown error'
}

function outcomeFromError(error: { errMsg?: string; errno?: number } | undefined): PaymentLaunchOutcome {
  // uni-app / WeChat do not document a stable cancel code; errMsg carries "cancel".
  if (/cancel/i.test(error?.errMsg ?? '')) {
    lastLaunchError = null
    return 'CANCELLED'
  }
  lastLaunchError = formatPaymentError(error)
  console.error('[trade] requestPayment failed', error)
  return 'FAILED'
}

export function createWechatPaymentLauncher(options: {
  // Only the App (Android, iOS) can open the WeChat OpenSDK payment sheet.
  isApp: boolean
  // Only WeChat Mini Program can invoke JSAPI `wx.requestPayment`.
  isMpWeixin?: boolean
  requestPayment: RequestPayment | null
  requestJsapiPayment?: RequestJsapiPayment | null
}): PaymentLauncherPort {
  return {
    launchWechatApp(appCall) {
      lastLaunchError = null
      const requestPayment = options.requestPayment
      if (!options.isApp || !requestPayment) return Promise.resolve('UNSUPPORTED')
      return new Promise<PaymentLaunchOutcome>((resolve) => {
        try {
          requestPayment({
            provider: 'wxpay',
            orderInfo: toWechatAppOrderInfo(appCall),
            success: () => {
              lastLaunchError = null
              resolve('LAUNCHED')
            },
            fail: (error) => resolve(outcomeFromError(error)),
          })
        } catch (error) {
          lastLaunchError = error instanceof Error ? error.message : String(error)
          console.error('[trade] requestPayment threw', error)
          resolve('FAILED')
        }
      })
    },
    launchWechatJsapi(jsapiCall) {
      lastLaunchError = null
      const requestJsapi = options.requestJsapiPayment ?? null
      if (!options.isMpWeixin || !requestJsapi) return Promise.resolve('UNSUPPORTED')
      return new Promise<PaymentLaunchOutcome>((resolve) => {
        try {
          requestJsapi({
            ...toWechatJsapiRequestParams(jsapiCall),
            success: () => {
              lastLaunchError = null
              resolve('LAUNCHED')
            },
            fail: (error) => resolve(outcomeFromError(error)),
          })
        } catch (error) {
          lastLaunchError = error instanceof Error ? error.message : String(error)
          console.error('[trade] requestPayment threw', error)
          resolve('FAILED')
        }
      })
    },
  }
}

function isAppPlatform(): boolean {
  let app = false
  // #ifdef APP-PLUS
  app = true
  // #endif
  return app
}

function isMpWeixinPlatform(): boolean {
  let mp = false
  // #ifdef MP-WEIXIN
  mp = true
  // #endif
  return mp
}

function defaultRequestJsapiPayment(): RequestJsapiPayment | null {
  const bareWx = typeof wx === 'undefined' ? undefined : wx
  if (typeof bareWx?.requestPayment === 'function') {
    return (options) => {
      const { provider: _provider, ...wxParams } = options
      bareWx.requestPayment!(wxParams)
    }
  }
  const wxRuntime = (globalThis as unknown as { wx?: { requestPayment?: RequestJsapiPayment } }).wx
  if (typeof wxRuntime?.requestPayment === 'function') {
    return (options) => {
      const { provider: _provider, ...wxParams } = options
      wxRuntime.requestPayment!(wxParams)
    }
  }
  if (typeof uni !== 'undefined' && typeof uni.requestPayment === 'function') {
    return (options) => {
      const { provider: _provider, ...wxParams } = options
      uni.requestPayment(wxParams as unknown as UniApp.RequestPaymentOptions)
    }
  }
  return null
}

export const wechatPaymentLauncher = createWechatPaymentLauncher({
  isApp: isAppPlatform(),
  isMpWeixin: isMpWeixinPlatform(),
  requestPayment: typeof uni !== 'undefined' && typeof uni.requestPayment === 'function'
    ? (options) => uni.requestPayment(options as unknown as UniApp.RequestPaymentOptions)
    : null,
  requestJsapiPayment: defaultRequestJsapiPayment(),
})
