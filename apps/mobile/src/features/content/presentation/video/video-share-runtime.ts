import {
  copiedCodeHint,
  planVideoShare,
  ShareCodeDetector,
  type SharePlatform,
  type VideoShareChannel,
} from '../../application/video-share'
import type { ContentShareCodeTarget } from '../../data/content-video-api'
import { contentVideoApi } from '../../data/content-video-api-client'
import { buildContentVideoUrl } from '../../navigation/content-routes'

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

const detector = new ShareCodeDetector<ContentShareCodeTarget>(
  () => new Promise((resolve) => {
    uni.getClipboardData({ success: (result) => resolve(result.data ?? null), fail: () => resolve(null) })
  }),
  (code) => contentVideoApi.resolveShareCode(code),
)

/** A code this App just shared is not offered back to the same person. */
export function rememberSharedCode(code: string): void {
  detector.remember(code)
}

/**
 * App.vue onShow, App only (a web page would have to ask for clipboard access): when the clipboard
 * holds a share code, ask whether to open the video it points at.
 */
export async function checkClipboardShareCode(): Promise<void> {
  if (currentSharePlatform() !== 'app') return
  const target = await detector.detect()
  if (!target) return
  uni.showModal({
    title: '朋友分享给你一个视频',
    content: target.title,
    confirmText: '去看看',
    cancelText: '不看了',
    success: ({ confirm }) => {
      if (confirm) uni.navigateTo({ url: buildContentVideoUrl(target.videoId, target.cityCode) })
    },
  })
}
