export interface MpSharePayload {
  title: string
  path: string
  imageUrl?: string
}

export interface MpTimelinePayload {
  title: string
  query?: string
  imageUrl?: string
}

export interface MpPageShareMeta {
  title?: string
  path?: string
  imageUrl?: string
}

const DEFAULT_SHARE_TITLE = '汇智地空'
const DEFAULT_SHARE_PATH = '/pages/home/index'

const pageShareRegistry = new Map<string, MpPageShareMeta>()

function normalizeSharePath(path: string | undefined): string {
  const trimmed = (path ?? '').trim()
  if (!trimmed) return DEFAULT_SHARE_PATH
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

function normalizeRouteKey(route: string): string {
  const trimmed = route.trim()
  if (!trimmed) return ''
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  const qIndex = withSlash.indexOf('?')
  return qIndex >= 0 ? withSlash.slice(0, qIndex) : withSlash
}

export function setMpPageShare(route: string, meta: MpPageShareMeta): void {
  const key = normalizeRouteKey(route)
  if (!key) return
  pageShareRegistry.set(key, {
    ...(meta.title?.trim() ? { title: meta.title.trim() } : {}),
    ...(meta.path?.trim() ? { path: normalizeSharePath(meta.path) } : {}),
    ...(meta.imageUrl?.trim() ? { imageUrl: meta.imageUrl.trim() } : {}),
  })
}

export function clearMpPageShare(route: string): void {
  const key = normalizeRouteKey(route)
  if (key) pageShareRegistry.delete(key)
}

export function buildMpShareAppMessage(input: MpPageShareMeta = {}): MpSharePayload {
  const title = input.title?.trim() || DEFAULT_SHARE_TITLE
  const path = normalizeSharePath(input.path)
  const imageUrl = input.imageUrl?.trim()
  return imageUrl ? { title, path, imageUrl } : { title, path }
}

export function buildMpShareTimeline(input: {
  title?: string
  query?: string
  imageUrl?: string
} = {}): MpTimelinePayload {
  const title = input.title?.trim() || DEFAULT_SHARE_TITLE
  const query = input.query?.trim().replace(/^\?/, '')
  const imageUrl = input.imageUrl?.trim()
  return {
    title,
    ...(query ? { query } : {}),
    ...(imageUrl ? { imageUrl } : {}),
  }
}

export function resolveMpPageShare(route: string, fallback: MpPageShareMeta): MpSharePayload {
  const stored = pageShareRegistry.get(normalizeRouteKey(route))
  return buildMpShareAppMessage({
    title: stored?.title || fallback.title,
    path: fallback.path || stored?.path,
    imageUrl: stored?.imageUrl || fallback.imageUrl,
  })
}

export function resolveMpTimelineShare(
  route: string,
  fallback: { title?: string; query?: string; imageUrl?: string },
): MpTimelinePayload {
  const stored = pageShareRegistry.get(normalizeRouteKey(route))
  return buildMpShareTimeline({
    title: stored?.title || fallback.title,
    query: fallback.query,
    imageUrl: stored?.imageUrl || fallback.imageUrl,
  })
}
