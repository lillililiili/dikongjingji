import { describe, expect, it } from 'vitest'
import pagesSource from '../../../../../pages.json?raw'
import filterSource from '../components/CatalogFilterSheet.vue?raw'
import headerSource from '../components/CatalogHeader.vue?raw'
import cardSource from '../components/InspectionServiceCard.vue?raw'
import toolbarSource from '../components/CatalogToolbar.vue?raw'
import pageSource from '../pages/InspectionCatalogPage.vue?raw'

import {
  CATALOG_PAGE_SIZE,
  EMPTY_CATALOG_CONTENT,
  applyCatalogCategory,
  applyCatalogSearch,
  applyCatalogSort,
  mergeCatalogPage,
  normalizeCatalogEntry,
  resolveCatalogContent,
} from './inspection-catalog'
import { createServiceIntent } from '../../../application/catalog/inspection-service-intent'
import type {
  InspectionCatalogContent,
  InspectionCatalogService,
} from './inspection-catalog'

const service = (
  id: string,
  overrides: Partial<InspectionCatalogService> = {},
): InspectionCatalogService => ({
  id,
  category: 'TRANSMISSION',
  categoryLabel: '输电',
  title: `电力巡检服务 ${id}`,
  description: '杆塔精细巡检 · 导线通道检测 · 缺陷报告',
  tags: ['高精度建模', 'AI 缺陷识别', '巡检报告'],
  imageUrl: '/static/images/inspection/service-power-line.webp',
  price: {
    mode: 'STARTING_PRICE',
    startingAmountMinor: 69900,
    currency: 'CNY',
    unitLabel: '公里',
  },
  rating: 4.9,
  servedCountLabel: '已服务 8,560+',
  distanceKm: 2.4,
  ...overrides,
})

const content: InspectionCatalogContent = {
  services: [service('power-001')],
}

describe('power inspection catalog query', () => {
  it('accepts only the POWER entry and rejects old non-power M01 categories', () => {
    expect(normalizeCatalogEntry(undefined)).toEqual({
      accepted: true,
      category: 'ALL',
    })
    expect(normalizeCatalogEntry('POWER')).toEqual({
      accepted: true,
      category: 'ALL',
    })
    expect(normalizeCatalogEntry('OIL_GAS')).toEqual({
      accepted: false,
      category: 'ALL',
    })
    expect(normalizeCatalogEntry('PHOTOVOLTAIC')).toEqual({
      accepted: false,
      category: 'ALL',
    })
  })

  it('trims and limits search text, then resets pagination', () => {
    const query = applyCatalogSearch(
      {
        keyword: '',
        category: 'CABLE',
        sort: 'PRICE_ASC',
        page: 4,
        size: CATALOG_PAGE_SIZE,
      },
      `  ${'巡'.repeat(55)}  `,
    )

    expect(query.keyword).toBe('巡'.repeat(50))
    expect(query.page).toBe(1)
  })

  it('resets pagination when category changes', () => {
    const query = applyCatalogCategory(
      {
        keyword: '巡检',
        category: 'ALL',
        sort: 'COMPREHENSIVE',
        page: 3,
        size: CATALOG_PAGE_SIZE,
      },
      'SUBSTATION',
    )

    expect(query.category).toBe('SUBSTATION')
    expect(query.page).toBe(1)
  })

  it('falls back from distance sorting without a valid location', () => {
    const current = {
      keyword: '',
      category: 'ALL' as const,
      sort: 'COMPREHENSIVE' as const,
      page: 1,
      size: CATALOG_PAGE_SIZE,
    }

    expect(applyCatalogSort(current, 'DISTANCE_ASC', false)).toEqual({
      query: current,
      fallbackReason: '需要位置权限才能按距离排序',
    })
    expect(applyCatalogSort(current, 'PRICE_DESC', false).query.sort).toBe(
      'PRICE_DESC',
    )
  })
})

describe('power inspection catalog state', () => {
  it('deduplicates appended pages and reports the no-more state', () => {
    expect(
      mergeCatalogPage(
        [service('power-001'), service('power-002')],
        [service('power-002'), service('power-003')],
        false,
      ),
    ).toEqual({
      services: [
        service('power-001'),
        service('power-002'),
        service('power-003'),
      ],
      hasMore: false,
    })
  })

  it('creates a typed detail intent and rejects an empty service id', () => {
    expect(createServiceIntent('OPEN_DETAIL', ' power-001 ')).toEqual({
      type: 'OPEN_DETAIL',
      serviceId: 'power-001',
    })
    expect(() => createServiceIntent('OPEN_DETAIL', '   ')).toThrow(
      'serviceId is required',
    )
  })

  it('exposes visual fixtures only in development', () => {
    expect(resolveCatalogContent('development', content)).toBe(content)
    expect(resolveCatalogContent('production', content)).toEqual(
      EMPTY_CATALOG_CONTENT,
    )
  })
})

describe('power inspection catalog visual and production contracts', () => {
  it('uses the approved icon library for every visible M02 control', () => {
    expect(headerSource).toContain('type="left"')
    expect(headerSource).toContain('type="headphones"')
    expect(headerSource).toContain('type="search"')
    expect(headerSource).toContain('type="tune"')
    expect(toolbarSource).toContain('type="location"')
    expect(toolbarSource).toContain("'arrow-up'")
    expect(toolbarSource).toContain("'arrow-down'")
    expect(cardSource).toContain('type="star-filled"')
    expect(filterSource).toContain("'checkbox-filled'")
    expect(
      [headerSource, toolbarSource, cardSource].join('\n'),
    ).not.toMatch(/[🔍🎧⭐↕⌄]/u)
  })

  it('keeps the approved inspection labels and five development catalog cards', () => {
    expect(headerSource).toContain('巡检服务')
    expect(headerSource).toContain('搜索巡检服务、场景或关键词')
    expect(pageSource).toContain('<RootAppTabBar active="SERVICE" />')
    expect(pageSource).toContain('handleInspectionServiceIntent')
    expect(pageSource).toContain('if (import.meta.env.DEV)')
    expect(pageSource).toContain(
      "'../fixtures/development-catalog-source'",
    )
    expect(pageSource).toContain(
      'content.value = EMPTY_CATALOG_CONTENT',
    )
    expect(pagesSource).toContain('"navigationBarTitleText": "巡检服务"')
    expect(pagesSource).toMatch(
      /"path": "pages\/service\/inspection\/catalog"[\s\S]*?"navigationStyle": "custom"/,
    )
  })
})
