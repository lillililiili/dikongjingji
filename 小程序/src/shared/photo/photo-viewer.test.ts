import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import pagesJson from '../../pages.json?raw'
import { setMediaApiBase } from '../http/business-media'
import { DEMO_MEDIA_ORIGIN, rewriteDemoMedia } from '../http/media-url'
import { photoPageText, usePhotoViewerStore } from './photo-viewer'
import { getAllPagePaths, getAllPages } from '@/shared/test-utils/pages-config'

describe('photo viewer (board PhotoViewer)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    setMediaApiBase('')
  })

  it('keeps only controlled picture addresses and a start inside the list', () => {
    const store = usePhotoViewerStore()
    store.show({
      title: '评价图片',
      subtitle: '王** · 11/03',
      startIndex: 5,
      photos: [
        { url: 'https://cdn.example.test/a.jpg', alt: 'a', tag: '' },
        { url: 'http://evil.example.test/b.jpg', alt: 'b', tag: '' },
        { url: '/static/preview/c.jpg', alt: 'c', tag: '' },
        { url: 'javascript:alert(1)', alt: 'd', tag: '' },
      ],
    })
    expect(store.request?.photos.map((photo) => photo.alt)).toEqual(['a', 'c'])
    expect(store.request?.startIndex).toBe(1)
  })

  it('writes the page counter and has its page', () => {
    expect(photoPageText(0, 3)).toEqual({ text: '1 / 3', aria: '第 1 张，共 3 张' })
    expect(getAllPagePaths(JSON.parse(pagesJson))).toContain('pages/common/photo-viewer')
  })

  it('opens and saves the selected original after an unavailable picture is filtered out', async () => {
    const save = vi.fn().mockResolvedValue({ until: null })
    const photos = ['http://outside.test/photo', '/static/detail.jpg', '/static/next.jpg']
      .map((url) => ({ url, alt: '', tag: '' }))
    const store = usePhotoViewerStore()
    store.show({ title: '', subtitle: '', startIndex: 1, photos, save })
    expect(store.request?.startIndex).toBe(0)
    await store.request?.save?.(0)
    expect(save).toHaveBeenCalledWith(1)
  })

  it('opens a demo picture served from the configured LAN media origin', () => {
    const url = rewriteDemoMedia(`${DEMO_MEDIA_ORIGIN}/catalog/picture.jpg`, 'http://192.168.1.20:18420/api/v1', true)
    const store = usePhotoViewerStore()
    store.show({ title: '', subtitle: '', startIndex: 0, photos: [{ url, alt: '', tag: '' }] })
    expect(store.request?.photos).toHaveLength(1)
  })

  it('opens same-API dev and operator media on Android emulator or LAN IP while rejecting foreign HTTP origins', () => {
    setMediaApiBase('http://10.0.2.2:18420')
    const store = usePhotoViewerStore()
    store.show({
      title: '一台机器狗如何完成园区夜间巡逻',
      subtitle: '鹰眼智能巡检',
      startIndex: 1,
      photos: [
        { url: 'http://10.0.2.2:18420/api/v1/dev-media/images/preview/content-park-patrol.webp', alt: '封面', tag: '' },
        { url: 'http://10.0.2.2:18420/api/v1/dev-media/ops/covers/0b7c4c9e-1f7a-4c3e-9d55-2b3a4c5d6e7f.png', alt: '配图', tag: '' },
        { url: 'http://192.168.1.99:18420/api/v1/dev-media/images/preview/content-park-patrol.webp', alt: '异源', tag: '' },
      ],
    })
    expect(store.request?.photos.map((photo) => photo.alt)).toEqual(['封面', '配图'])
    expect(store.request?.startIndex).toBe(1)
  })
})
