import { uploadedFileName } from '@/core/ops/media-api'

import { statuses, type Desk, type Item, type MaterialInput, type Source, type SourceInput } from './selection-api'

const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/

function validDomain(value: string) {
  return value.length <= 180 && domainPattern.test(value) && !/\.(?:local|lan|localhost|internal)$/.test(value)
}

export function authorized(source?: Source, now = Date.now()): source is Source {
  return !!source?.active && Date.parse(source.expiresAt) > now
}

/** 手动供稿和检索出处都只允许公开域名、HTTPS 和单个受限的标识参数。 */
export function originalLink(value: string, domain?: string) {
  if (!domain || !validDomain(domain.toLowerCase()) || value.length > 400 || /[\s\\#\p{Cc}]/u.test(value)) return ''
  const match = /^https:\/\/([^/?]+)(\/[^?]*)?(?:\?((?:id|articleId|item|p)=[a-zA-Z0-9_-]{1,80}))?$/i.exec(value)
  if (!match || match[1]?.toLowerCase() !== domain.toLowerCase()) return ''
  if (match[3] && !/^(?:id|articleId|item|p)=/.test(match[3])) return ''
  try {
    const path = decodeURIComponent(match[2] ?? '')
    if (path.includes('..') || /\\|\/\/|\/\.(?:\/|$)|\p{Cc}/u.test(path)) return ''
    return value
  } catch {
    return ''
  }
}

export function selectionLinks(item: Item, source?: Source) {
  if (item.mode === 'WEB') {
    return [item.url, item.secondaryUrl].flatMap((value, index) => {
      if (!value) return []
      // 域名显示与跳转使用同一地址。保留原字符串校验，避免 URL 自动规整端口和路径。
      let domain = ''
      try { domain = new URL(value).hostname } catch { /* 只展示无法核查提示 */ }
      const href = originalLink(value, domain)
      return [{ label: index ? '来源二' : '来源一', href, domain: href ? domain : '' }]
    })
  }
  const domain = source?.domain ?? ''
  const href = item.sourceId && item.sourceId === source?.id ? originalLink(item.url, domain) : ''
  return [{ label: '核查原文', domain: href ? domain : '', href }]
}

export function statusTone(item: Item) {
  return item.status === 'BLOCKED' && item.reason?.startsWith('试跑通过') ? 'TRIAL' : item.status
}

export function statusLabel(item: Item) {
  if (item.status === 'FOUND' && item.mode === 'LICENSED') return '待补原件'
  if (statusTone(item) === 'TRIAL') return '试跑通过'
  return statuses[item.status]
}

export function canWithdraw(item: Item): boolean {
  return ['PUBLISHED', 'READY', 'PROCESSING'].includes(item.status)
}

export const reviewAdvice = '千问对终稿统一审核一次，有图时同时审核配图。未通过即停止，配图读取失败也不能去图发布。'
export const autoPublishAdvice = '符合发布条件的新稿审核通过后自动发布到 App。'

export function coverAdvice({ coverReady }: Pick<Desk, 'coverReady'>) {
  return coverReady
    ? '优先使用授权配图，未提供时使用主题封面。'
    : '优先使用授权配图，未提供时按纯文字审核。'
}

export function sourceProblem(body: SourceInput, now = Date.now()): string {
  if (body.name.length < 2 || body.name.length > 40) return '请填写 2–40 字的来源名称'
  if (!validDomain(body.domain)) return '请填写一个有效域名，不含协议、端口或路径'
  if (body.licenseRef.length < 2 || body.licenseRef.length > 100) return '请填写 2–100 字的授权凭证编号'
  if (!(Date.parse(body.expiresAt) > now)) return '授权到期时间须晚于当前时间'
  return ''
}

export function materialProblem(body: MaterialInput, sources: Source[], now = Date.now()): string {
  const source = sources.find(row => row.id === body.sourceId)
  if (!authorized(source, now)) return '请选择授权有效的来源'
  if (!originalLink(body.url, source.domain)) return '链接须使用该来源的 HTTPS 域名，最多 400 字，仅允许一个 id、articleId、item 或 p 参数'
  const titleLimit = body.reprintAuthorized ? 60 : 120
  if (!body.title.trim() || body.title.length > titleLimit) return '请填写 1–' + titleLimit + ' 字的原文标题'
  if (body.reprintAuthorized && (!body.originalAuthor?.trim() || body.originalAuthor.length > 60)) {
    return '转载原文须填写 1–60 字的原作者署名'
  }
  const age = now - Date.parse(body.publishedAt)
  if (!Number.isFinite(age) || age < 0 || age > 30 * 86400000) return '请选择过去 30 天内的原文发布时间'
  const minimum = body.reprintAuthorized ? 1 : 150
  if (body.evidence.trim().length < minimum || body.evidence.length > 6000) {
    return '请填写 ' + minimum + '–6000 字的授权原件内容'
  }
  if (body.coverUrl !== null && (!uploadedFileName(body.coverUrl) || !/\.(?:jpg|png|webp)$/.test(body.coverUrl))) {
    return '请上传已获授权的封面图'
  }
  if (body.imageAuthorized && !body.coverUrl) return '使用原图须先上传已获授权的封面图'
  if (body.imageAuthorized && (!body.imageCredit?.trim() || body.imageCredit.length > 60)) {
    return '使用原图须填写 1–60 字的图片署名'
  }
  return ''
}
