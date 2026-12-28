import { publicRequest } from '@/shared/http/public-api-request'

interface Signature { appId: string; nonceStr: string; timestamp: number; signature: string }
interface Wechat {
  config(options: Signature & { debug: false; jsApiList: string[] }): void
  ready(callback: () => void): void
  error(callback: () => void): void
  chooseImage(options: {
    count: 1; sourceType: ['camera' | 'album']; sizeType: ['compressed' | 'original']
    success(data: { localIds: string[] }): void
    cancel(): void
    fail(): void
  }): void
  getLocalImgData(options: {
    localId: string
    success(data: { localData: string }): void
    fail(): void
  }): void
  scanQRCode(options: {
    needResult: 1; scanType: ['qrCode']
    success(data: { resultStr: string }): void
    cancel(): void
    fail(): void
  }): void
}

function sdk(): Wechat | undefined {
  return (window as Window & { wx?: Wechat }).wx
}

function loadSdk(): Promise<Wechat> {
  const existing = sdk()
  if (existing?.config) return Promise.resolve(existing)
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js'
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.onerror = () => reject(new Error('微信组件加载失败'))
    script.onload = () => {
      const wx = sdk()
      if (wx?.config) resolve(wx)
      else reject(new Error('微信组件不可用'))
    }
    document.head.appendChild(script)
  })
}

let pending: Promise<Wechat | null> | undefined
let signedPage = ''
let picker: Wechat | undefined

// 仅微信内请求配置。哈希路由不参与签名，原始查询串必须保留。
export function prepareWechat(): Promise<Wechat | null> {
  if (!/MicroMessenger/i.test(navigator.userAgent)) return Promise.resolve(null)
  const url = location.href.split('#')[0]
  if (pending && signedPage === url) return pending
  picker = undefined
  signedPage = url
  pending = new Promise<Wechat | null>((resolve) => {
    let ended = false
    const timer = window.setTimeout(() => finish(null), 3500)
    function finish(result: Wechat | null) {
      if (ended) return
      ended = true
      clearTimeout(timer)
      resolve(result)
    }
    void publicRequest<Signature | null>({ method: 'POST', url: '/api/v1/platform/wechat/js-sdk', data: { url } })
      .then(async (config) => {
        if (ended || !config?.signature || !config.appId) return finish(null)
        const wx = await loadSdk()
        if (ended) return
        wx.config({ ...config, debug: false, jsApiList: ['scanQRCode', 'chooseImage', 'getLocalImgData'] })
        wx.ready(() => finish(wx))
        wx.error(() => finish(null))
      }).catch(() => finish(null))
  })
  const request = pending
  void request.then((result) => {
    if (request !== pending) return
    if (!result) pending = undefined
    else picker = result
  })
  return request
}

// 从用户的点击回调直接唤起微信选图。只读取本地数据，不调用微信上传接口。
export function chooseWechatImage(options: UniApp.ChooseImageOptions, active: () => boolean): boolean {
  const wx = picker
  if (!wx?.chooseImage || !wx.getLocalImgData || signedPage !== location.href.split('#')[0]) return false
  function fail() {
    if (!active()) return
    picker = undefined
    options.fail?.({ errMsg: 'chooseImage:fail' })
  }
  try {
    wx.chooseImage({
      count: 1,
      sourceType: [options.sourceType?.[0] === 'camera' ? 'camera' : 'album'],
      sizeType: [options.sizeType?.[0] === 'original' ? 'original' : 'compressed'],
      cancel: () => { if (active()) options.fail?.({ errMsg: 'chooseImage:fail cancel' }) },
      fail,
      success({ localIds }) {
        if (!active()) return
        if (!localIds?.[0]) return fail()
        wx.getLocalImgData({
          localId: localIds[0], fail,
          success({ localData }) {
            if (!active()) return
            try {
              // iOS 会带 data URL 前缀，部分 Android 微信直接返回 Base64。
              const encoded = localData.slice(localData.indexOf(',') + 1)
              const bytes = Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0))
              const type = bytes[0] === 137 ? 'image/png' : 'image/jpeg'
              const path = URL.createObjectURL(new Blob([bytes], { type }))
              options.success?.({ tempFilePaths: [path], tempFiles: [{ path, size: bytes.length }] })
            } catch { fail() }
          },
        })
      },
    })
    return true
  } catch {
    picker = undefined
    return false
  }
}
