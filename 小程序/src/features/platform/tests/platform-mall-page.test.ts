import { describe, expect, it } from 'vitest'

import pages from '../../../pages.json'
import mallRouteSource from '../../../pages/mall/index.vue?raw'
import { getAllPagePaths, getAllPages } from '@/shared/test-utils/pages-config'

describe('legacy mall link', () => {
  it('hosts the mall catalog and sends unavailable legacy links back to recommendations', () => {
    expect(mallRouteSource).toContain('<MallChannel')
    expect(mallRouteSource).toContain('if (!MALL_PREVIEW_ENABLED)')
    expect(mallRouteSource).toContain("openHomeChannel('RECOMMEND')")
    expect(getAllPagePaths(pages).includes('pages/mall/index')).toBe(true)
    expect(pages.tabBar.list.some(tab => tab.pagePath === 'pages/mall/index')).toBe(false)
  })
})
