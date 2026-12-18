import { APP_NAME } from '@/shared/app-brand'

// 视频的淘宝式分享（contracts/openapi-content.yaml 1.5.0）：分享面板的渠道、每个渠道怎么执行、分享文字和口令识别。
// 只有规则，不碰 uni，页面和 App.vue 用它。

export type VideoShareChannel = 'WECHAT_SESSION' | 'WECHAT_TIMELINE' | 'QQ' | 'COPY_CODE' | 'COPY_LINK' | 'SYSTEM'

export interface VideoShareChannelOption {
  channel: VideoShareChannel
  label: string
  // 只在 App 里出现（系统分享）。
  appOnly?: boolean
}

export const VIDEO_SHARE_CHANNELS: readonly VideoShareChannelOption[] = [
  { channel: 'WECHAT_SESSION', label: '微信好友' },
  { channel: 'WECHAT_TIMELINE', label: '朋友圈' },
  { channel: 'QQ', label: 'QQ' },
  { channel: 'COPY_CODE', label: '复制口令' },
  { channel: 'COPY_LINK', label: '复制链接' },
  { channel: 'SYSTEM', label: '更多', appOnly: true },
]

export type SharePlatform = 'app' | 'web' | 'other'

export type ShareExecution =
  | { kind: 'NATIVE'; provider: 'weixin' | 'qq'; scene?: 'WXSceneSession' | 'WXSceneTimeline' }
  | { kind: 'SYSTEM' }
  | { kind: 'COPY'; what: 'CODE' | 'LINK'; hint: string }

const TARGET_APPS: Partial<Record<VideoShareChannel, string>> = {
  WECHAT_SESSION: '微信',
  WECHAT_TIMELINE: '微信',
  QQ: 'QQ',
}

/**
 * 一个渠道怎么执行。App 里调起微信、QQ 或系统分享；网页里调不起来，和淘宝一样复制口令，再提示去哪里粘贴。
 */
export function planVideoShare(channel: VideoShareChannel, platform: SharePlatform): ShareExecution {
  if (platform === 'app') {
    if (channel === 'WECHAT_SESSION') return { kind: 'NATIVE', provider: 'weixin', scene: 'WXSceneSession' }
    if (channel === 'WECHAT_TIMELINE') return { kind: 'NATIVE', provider: 'weixin', scene: 'WXSceneTimeline' }
    if (channel === 'QQ') return { kind: 'NATIVE', provider: 'qq' }
    if (channel === 'SYSTEM') return { kind: 'SYSTEM' }
  }
  if (channel === 'COPY_LINK') return { kind: 'COPY', what: 'LINK', hint: '链接已复制' }
  return { kind: 'COPY', what: 'CODE', hint: copiedCodeHint(channel) }
}

/** 复制口令后的提示；微信、QQ 调不起来（没装、没配置）时也用它。 */
export function copiedCodeHint(channel: VideoShareChannel): string {
  const app = TARGET_APPS[channel]
  return app ? `口令已复制，打开${app}粘贴给好友` : '口令已复制，粘贴给好友就能看'
}

export function visibleVideoShareChannels(platform: SharePlatform): VideoShareChannelOption[] {
  return VIDEO_SHARE_CHANNELS.filter((option) => !option.appOnly || platform === 'app')
}

export const SHARE_APP_NAME = APP_NAME

/**
 * 分享出去的那段话：“【百工智汇】标题 ¥口令¥ 复制这段话打开百工智汇 App 查看”，有公网地址时再带上链接，
 * 没装 App 的人点链接在网页里看。
 */
export function buildVideoShareText(title: string, code: string, link: string | null): string {
  const text = `【${SHARE_APP_NAME}】${title.trim()} ¥${code}¥ 复制这段话打开${SHARE_APP_NAME} App 查看`
  return link && /^https?:\/\//.test(link) ? `${text} ${link}` : text
}

// 口令前后是 ¥ 或全角 ￥，中间 6~16 位字母数字，至少有一个字母（“¥1299¥”这种价格不算）。
const SHARE_CODE_PATTERN = /[¥￥](?=[A-Za-z0-9]*[A-Za-z])([A-Za-z0-9]{6,16})[¥￥]/

/** 从一段文字（剪贴板）里找口令。 */
export function extractShareCode(text: string | null | undefined): string | null {
  return text ? SHARE_CODE_PATTERN.exec(text)?.[1] ?? null : null
}

/**
 * App 回到前台时识别剪贴板里的口令。同一个口令只问一次（包括自己刚复制的），查不到（口令不对、视频下线、
 * 网络不通）就当没看见。
 */
export class ShareCodeDetector<T> {
  private readonly handled = new Set<string>()

  constructor(
    private readonly readClipboard: () => Promise<string | null>,
    private readonly resolve: (code: string) => Promise<T>,
  ) {}

  /** 自己分享出去的口令不再问自己。 */
  remember(code: string): void {
    this.handled.add(code)
  }

  async detect(): Promise<T | null> {
    const code = extractShareCode(await this.readClipboard().catch(() => null))
    if (!code || this.handled.has(code)) return null
    this.handled.add(code)
    try {
      return await this.resolve(code)
    } catch {
      return null
    }
  }
}
