import { describe, expect, it } from 'vitest'

import { businessImage, resolveCoursePlaybackUrl } from './business-media'
import { isMediaUrl, rewriteDemoMedia } from './media-url'

describe('enrolled lesson playback', () => {
  it('restricts local tickets to the preview API while keeping regular HTTPS playback', () => {
    const origin = 'http://127.0.0.1:18446'
    const path = '/api/v1/dev-media/course/lessons/32e9b2c0-824f-4c2c-b2a0-b2f23398342b'
    expect(resolveCoursePlaybackUrl(path, origin + '/', true)).toBe(origin + path)
    expect(resolveCoursePlaybackUrl(path, origin, false)).toBeNull()
    expect(resolveCoursePlaybackUrl(path, '', true)).toBeNull()
    expect(resolveCoursePlaybackUrl(path + '/extra', origin, true)).toBeNull()
    expect(resolveCoursePlaybackUrl('https://other.example.com' + path, origin, true)).toBeNull()
    expect(resolveCoursePlaybackUrl('https://cdn.example.com/a.mp4', origin, false)).toBe('https://cdn.example.com/a.mp4')
  })
})

describe('picture addresses', () => {
  it('lets only HTTPS through, and leaves responses alone outside the demo', () => {
    expect(isMediaUrl('https://cdn.example.com/a.png')).toBe(true)
    expect(isMediaUrl('http://192.168.1.9:19420/api/v1/mall/media/products/a.png')).toBe(false)
    expect(isMediaUrl(null)).toBe(false)
    const body = { coverImage: { url: 'https://media.demo.localhost/api/v1/mall/media/products/a.png' } }
    expect(rewriteDemoMedia(body, 'http://192.168.1.9:19420/api/v1/mall/products')).toBe(body)
  })

  it('a demo build reads the demo host from the address the API answered on, and nothing else over HTTP', () => {
    const body = { items: [{ url: 'https://media.demo.localhost/api/v1/mall/media/products/a.png', name: 'a', n: null }] }
    const rewritten = rewriteDemoMedia(body, 'http://192.168.1.9:19420/api/v1/mall/products?x=1', true)
    expect(rewritten).toEqual({ items: [{ url: 'http://192.168.1.9:19420/api/v1/mall/media/products/a.png', name: 'a', n: null }] })
    expect(isMediaUrl(rewritten.items[0].url)).toBe(true)
    expect(isMediaUrl('http://192.168.1.10:19420/a.png')).toBe(false)
    // The mappers go through businessImage: it has to pass what the demo rewrite produced (ops pictures too).
    const ops = rewriteDemoMedia({ url: 'https://media.demo.localhost/api/v1/dev/ops-media/cover-1.png' }, 'http://192.168.1.9:19420/api/v1/activities', true)
    expect(businessImage({ url: ops.url, alt: '封面' })).toEqual({ url: 'http://192.168.1.9:19420/api/v1/dev/ops-media/cover-1.png', alt: '封面' })
    expect(businessImage({ url: 'http://192.168.1.10:19420/api/v1/dev/ops-media/cover-1.png', alt: '' })).toBeNull()
  })
})
