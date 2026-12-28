// uni-app H5 applies an extra encoding layer to navigateTo/redirectTo URLs and an extra
// decode before onLoad. Direct browser links have the usual single layer.
export function pageSearchKeyword(query: Record<string, unknown> | undefined, path: string): string {
  const word = typeof query?.keyword === 'string' ? query.keyword : ''
  // #ifdef H5
  if (typeof window !== 'undefined') {
    const hash = window.location.hash.slice(1)
    const start = path + '?'
    if (hash.startsWith(start)) {
      const raw = new URLSearchParams(hash.slice(start.length)).get('keyword') ?? ''
      const state = window.history?.state
      if (state?.__type__ && state.current === hash && raw !== word && raw === encodeURIComponent(word)) {
        // Make this programmatic navigation shareable as an ordinary browser URL too.
        const url = new URL(window.location.href)
        url.hash = hash.replace(/([?&]keyword=)[^&]*/, (_, prefix: string) => prefix + encodeURIComponent(word))
        window.history.replaceState(state, '', url)
        return word
      }
      return raw
    }
    return word
  }
  // #endif
  // #ifdef APP-PLUS || MP-WEIXIN
  // App-Plus and WeChat leave the route builder's encoding in onLoad. Decode once so literal %20 survives.
  if (word.includes('%')) {
    try {
      return decodeURIComponent(word)
    } catch {
      return word
    }
  }
  // #endif
  return word
}
