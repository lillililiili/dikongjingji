export interface StackPageEntry {
  route?: string
  options?: Record<string, unknown>
  $page?: { fullPath?: string; options?: Record<string, unknown> }
  $route?: { fullPath?: string }
}

export interface ContentStackNavigationOptions {
  /** Only return via navigateBack when the target path is one of these prefixes (all paths when omitted). */
  returnTargets?: readonly string[]
  getPages?: () => StackPageEntry[]
  navigateBack?: () => void
  navigateTo?: (options: { url: string; fail?: () => void }) => void
  redirectTo?: (options: { url: string }) => void
}

const NATIVE_MAX_STACK_DEPTH = 10

function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part.replace(/\+/g, '%20'))
  } catch {
    return part
  }
}

function splitPathAndCanonicalUrl(rawUrl: string): { path: string; canonical: string } {
  const trimmed = rawUrl.trim()
  if (!trimmed) return { path: '', canonical: '' }
  const qIndex = trimmed.indexOf('?')
  const rawPath = qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed
  const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
  const search = qIndex >= 0 ? trimmed.slice(qIndex + 1) : ''
  const pairs: Array<[string, string]> = []
  for (const segment of search.split('&')) {
    if (!segment) continue
    const eq = segment.indexOf('=')
    const key = safeDecode(eq >= 0 ? segment.slice(0, eq) : segment).trim()
    const value = safeDecode(eq >= 0 ? segment.slice(eq + 1) : '').trim()
    if (key && value) pairs.push([key, value])
  }
  pairs.sort(([aKey, aVal], [bKey, bVal]) => aKey.localeCompare(bKey) || aVal.localeCompare(bVal))
  if (pairs.length === 0) return { path, canonical: path }
  const query = pairs.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&')
  return { path, canonical: `${path}?${query}` }
}

function resolveStackEntryCanonicalUrl(page: StackPageEntry | undefined): string | null {
  if (!page) return null
  const fullPath = page.$page?.fullPath ?? page.$route?.fullPath
  if (typeof fullPath === 'string' && fullPath.trim()) {
    return splitPathAndCanonicalUrl(fullPath).canonical
  }
  if (!page.route) return null
  const pageOptions = page.options ?? page.$page?.options ?? {}
  const parts: string[] = []
  for (const [key, value] of Object.entries(pageOptions)) {
    if (typeof value === 'string' && value.trim()) {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value.trim())}`)
    }
  }
  return splitPathAndCanonicalUrl(parts.length ? `/${page.route}?${parts.join('&')}` : `/${page.route}`).canonical
}

/**
 * Prevents 图文/视频详情 ⇄ 商家/服务商主页 back-and-forth duplicate stacking:
 * - pops back when the immediately preceding page on the stack is already the same target URL;
 * - falls back to redirectTo when the native 10-page stack ceiling is reached or navigateTo fails.
 */
export function openContentOrAuthorPage(url: string, options: ContentStackNavigationOptions = {}): void {
  const pages = (options.getPages ?? (() => getCurrentPages() as StackPageEntry[]))()
  const { path, canonical } = splitPathAndCanonicalUrl(url)
  const canReturn = !options.returnTargets || options.returnTargets.includes(path)
  const previous = pages.length >= 2 ? resolveStackEntryCanonicalUrl(pages[pages.length - 2]) : null
  if (canReturn && canonical && previous === canonical) {
    ;(options.navigateBack ?? (() => uni.navigateBack()))()
    return
  }
  const redirect = options.redirectTo ?? ((opts) => uni.redirectTo(opts))
  if (pages.length >= NATIVE_MAX_STACK_DEPTH) {
    redirect({ url })
    return
  }
  const navigate = options.navigateTo ?? ((opts) => uni.navigateTo(opts))
  navigate({
    url,
    fail: () => redirect({ url }),
  })
}
