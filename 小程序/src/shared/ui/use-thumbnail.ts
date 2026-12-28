import { reactive } from 'vue'
import { thumbnailUrl } from '@/shared/http/business-media'

// Scoped to the mounted page/card. An older API or decoding failure retries the untouched URL once.
export function useThumbnail() {
  const failed = reactive(new Set<string>())
  function thumbnail(url: string | null | undefined, edge: 160 | 480 | 960 = 480): string {
    if (!url) return ''
    const candidate = thumbnailUrl(url, edge)
    return failed.has(candidate) ? url : candidate
  }

  function retryOriginal(url: string | null | undefined, edge: 160 | 480 | 960 = 480): boolean {
    if (!url) return false
    const candidate = thumbnail(url, edge)
    if (candidate === url) return false
    failed.add(candidate)
    return true
  }
  return { thumbnail, retryOriginal }
}
