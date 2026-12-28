import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMediaApiBase, thumbnailUrl } from './business-media'
import { useThumbnail } from '../ui/use-thumbnail'

const origin = 'https://api.example.test:8443'
const file = '01234567-89ab-4def-8123-456789abcdef.jpg'
const url = origin + '/prod-public-assets/ops/ops-media/' + file

beforeEach(() => {
  setMediaApiBase(origin)
  vi.stubEnv('VITE_PUBLIC_MEDIA_BASE_URL', '')
})
afterEach(() => { setMediaApiBase(''); vi.unstubAllEnvs() })

describe('list thumbnails', () => {
  it('uses the public bucket only, with separate variants and one original retry', () => {
    const { thumbnail, retryOriginal } = useThumbnail()
    expect(thumbnail(url)).toBe(origin + '/api/v1/media/thumb/480/ops/' + file)
    expect(retryOriginal(url)).toBe(true)
    expect(thumbnail(url)).toBe(url)
    expect(retryOriginal(url)).toBe(false)
    expect(thumbnail(url, 160)).toBe(origin + '/api/v1/media/thumb/160/ops/' + file)
    expect(thumbnail(url.replace('/ops/ops-media/', '/mall/products/'), 960))
      .toBe(origin + '/api/v1/media/thumb/960/mall/' + file)
  })

  it('accepts an explicit files domain without redirecting other origins', () => {
    const bucket = 'https://files.example.test/demo-public-assets'
    vi.stubEnv('VITE_PUBLIC_MEDIA_BASE_URL', bucket + '/')
    expect(thumbnailUrl(bucket + '/ops/ops-media/' + file, 480)).toBe(origin + '/api/v1/media/thumb/480/ops/' + file)
    expect(thumbnailUrl(url, 480)).toBe(url)
  })

  it('does not alter signed links, unrelated hosts, videos, private attachments or static assets', () => {
    for (const original of [url + '?signature=abc', url.replace(origin, 'https://other.test'),
      url.replace('.jpg', '.mp4'), url.replace('public-assets', 'private'), '/static/a.png',
      url.replace(file, '../a.jpg'), url.replace('/ops/ops-media/', '/ops/products/')]) {
      expect(thumbnailUrl(original, 480)).toBe(original)
    }
  })
})
