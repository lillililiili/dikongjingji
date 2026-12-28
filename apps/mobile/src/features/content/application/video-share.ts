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
const RECOGNIZED_SHARE_PREFIXES = [`【${SHARE_APP_NAME}】`, '【百工智汇】'] as const

/**
 * 分享出去的那段话：“【人人低空】标题 ¥口令¥ 复制这段话打开人人低空 App 查看”，有公网地址时再带上链接，
 * 没装 App 的人点链接在网页里看。
 */
export function buildVideoShareText(title: string, code: string, link: string | null): string {
  const text = `【${SHARE_APP_NAME}】${title.trim()} ¥${code}¥ 复制这段话打开${SHARE_APP_NAME} App 查看`
  return link && /^https?:\/\//.test(link) ? `${text} ${link}` : text
}

const SHARE_CODE_PATTERN = /[¥￥]([A-Za-z0-9]{6,16})[¥￥]$/

/** 只识别本应用的分享文案（含历史品牌前缀）或单独的口令。标题也可能含有类似口令的文字，取提示语前的那一个。 */
export function extractShareCode(text: string | null | undefined): string | null {
  const value = text?.trim()
  if (!value) return null
  const branded = RECOGNIZED_SHARE_PREFIXES.some((prefix) => value.startsWith(prefix))
  const hint = branded ? value.lastIndexOf('复制这段话') : -1
  const match = SHARE_CODE_PATTERN.exec(hint < 0 ? value : value.slice(0, hint).trim())
  if (!match || (!branded && (match.index !== 0 || !/[A-Za-z]/.test(match[1])))) return null
  return match[1]
}

/** 只记住当前剪贴板已成功打开的口令。生成分享文案、请求失败或导航失败都不算打开。 */
export class ShareCodeDetector {
  private opened: string | null = null
  private checking = false

  constructor(
    private readonly readClipboard: () => Promise<string | null>,
    private readonly open: (code: string) => Promise<boolean>,
  ) {}

  async detect(): Promise<void> {
    if (this.checking) return
    this.checking = true
    try {
      const text = await this.readClipboard()
      if (text === null) return
      const code = extractShareCode(text)
      if (code === this.opened) return
      this.opened = null
      if (code && await this.open(code)) this.opened = code
    } catch {
      // 不记录剪贴板内容。临时失败允许下次回到前台重试。
    } finally {
      this.checking = false
    }
  }
}
