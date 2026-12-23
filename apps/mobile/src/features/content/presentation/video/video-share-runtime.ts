import {
  copiedCodeHint,
  planVideoShare,
  ShareCodeDetector,
  type SharePlatform,
  type VideoShareChannel,
} from '../../application/video-share'
import type { StackPageEntry } from '@/app-shell/navigation/content-stack-navigation'
import { contentVideoApi } from '../../data/content-video-api-client'
import { buildContentVideoUrl, CONTENT_VIDEO_PATH, parseContentVideoTarget } from '../../navigation/content-routes'

// The uni side of the video share (contracts/openapi-content.yaml 1.5.0): copy, call WeChat / QQ /
// the system sheet, and read the clipboard when the App comes to the front.

export interface VideoShareTarget {
  videoId: string
  title: string
  owner: string | null
  imageUrl: string | null
  // The public address of the video page (share-link.ts), shown to people without the App.
  link: string
}

export function currentSharePlatform(): SharePlatform {
  try {
    const platform = uni.getSystemInfoSync().uniPlatform
    if (platform === 'app') return 'app'
    if (platform === 'web') return 'web'
  } catch {
    // Unknown runtime: behave like the web (copy only).
  }
  return 'other'
}

function copy(text: string): Promise<boolean> {
  return new Promise((resolve) => {
    uni.setClipboardData({ data: text, showToast: false, success: () => resolve(true), fail: () => resolve(false) })
  })
}

// Like Taobao: after copying the code, say where to paste it and show the words copied.
async function copyWithGuide(text: string, hint: string): Promise<boolean> {
  if (!(await copy(text))) {
    uni.showToast({ title: '没有复制成功，请再试一次', icon: 'none' })
    return false
  }
  uni.showModal({ title: hint, content: text, showCancel: false, confirmText: '知道了' })
  return true
}

function nativeShare(
  provider: 'weixin' | 'qq',
  scene: 'WXSceneSession' | 'WXSceneTimeline' | undefined,
  target: VideoShareTarget,
  text: string,
): Promise<boolean> {
  if (typeof uni.share !== 'function' || !/^https?:\/\//.test(target.link)) return Promise.resolve(false)
  return new Promise((resolve) => {
    uni.share({
      provider,
      scene,
      type: 0,
      href: target.link,
      title: target.title,
      summary: text,
      imageUrl: target.imageUrl ?? undefined,
      success: () => resolve(true),
      fail: () => resolve(false),
    })
  })
}

function systemShare(text: string): Promise<boolean> {
  if (typeof uni.shareWithSystem !== 'function') return Promise.resolve(false)
  return new Promise((resolve) => {
    uni.shareWithSystem({ summary: text, success: () => resolve(true), fail: () => resolve(false) })
  })
}

/**
 * Shares once; true when it went out (or was copied). When WeChat or QQ cannot be called (not
 * installed, no share SDK configured) the code is copied instead, with where to paste it.
 */
export async function runVideoShare(
  channel: VideoShareChannel,
  target: VideoShareTarget,
  text: string,
  platform: SharePlatform = currentSharePlatform(),
): Promise<boolean> {
  const plan = planVideoShare(channel, platform)
  if (plan.kind === 'NATIVE') {
    return (await nativeShare(plan.provider, plan.scene, target, text)) || copyWithGuide(text, copiedCodeHint(channel))
  }
  if (plan.kind === 'SYSTEM') {
    return (await systemShare(text)) || copyWithGuide(text, copiedCodeHint(channel))
  }
  if (plan.what === 'LINK') {
    const copied = await copy(target.link)
    uni.showToast({ title: copied ? plan.hint : '没有复制成功，请再试一次', icon: 'none' })
    return copied
  }
  return copyWithGuide(text, plan.hint)
}

const detector = new ShareCodeDetector(
  () => new Promise((resolve) => {
    uni.getClipboardData({ success: (result) => resolve(result.data ?? null), fail: () => resolve(null) })
  }),
  openSharedVideo,
)

async function openSharedVideo(code: string): Promise<boolean> {
  // 只用服务端确认的视频和城市构造 App 内部路径，不访问剪贴板中的链接。
  const target = await contentVideoApi.resolveShareCode(code)
  const url = buildContentVideoUrl(target.videoId, target.cityCode)
  // 冷启动 onShow 可能早于首页入栈。最多等两秒，仍未就绪时留待下一次回前台。
  let pages = getCurrentPages() as StackPageEntry[]
  for (let i = 0; !pages.length && i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    pages = getCurrentPages() as StackPageEntry[]
  }
  const page = pages[pages.length - 1]
  if (!page) return false
  const current = parseContentVideoTarget(page.options ?? page.$page?.options)
  if (page.$page?.fullPath === url || (
    page.route?.replace(/^\/?/, '/') === CONTENT_VIDEO_PATH &&
    current.videoId === target.videoId && current.cityCode === target.cityCode
  )) return true
  return new Promise((resolve) => {
    uni.navigateTo({ url, success: () => resolve(true), fail: () => resolve(false) })
  })
}

/** 只在 App 回到前台时识别分享口令，H5 不访问剪贴板。 */
export async function checkClipboardShareCode(): Promise<void> {
  if (currentSharePlatform() === 'app') await detector.detect()
}
