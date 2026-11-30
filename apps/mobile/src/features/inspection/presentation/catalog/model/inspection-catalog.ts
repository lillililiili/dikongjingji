import type { InspectionServicePrice } from '../../../domain/inspection-portal-content'
import type {
  CatalogCategory,
  CatalogCategoryOption,
  CatalogFilterOption,
  CatalogFilterOptions,
  CatalogSort,
  InspectionCatalogService,
} from '../../../domain/inspection-catalog'

export type {
  CatalogCategory,
  CatalogCategoryOption,
  CatalogFilterOption,
  CatalogFilterOptions,
  CatalogSort,
  InspectionCatalogService,
} from '../../../domain/inspection-catalog'

export const CATALOG_PAGE_SIZE = 5

export const CATALOG_CATEGORIES = [
  { code: 'ALL', label: '全部' },
  { code: 'POWER', label: '电力' },
  { code: 'THERMAL', label: '热力' },
  { code: 'OIL_GAS', label: '油气' },
  { code: 'PHOTOVOLTAIC', label: '光伏' },
  { code: 'PARK', label: '园区' },
] as const

export type CatalogTopLevelCategory =
  (typeof CATALOG_CATEGORIES)[number]['code']

export type LegacyPowerCatalogCategory =
  | 'TRANSMISSION'
  | 'SUBSTATION'
  | 'DISTRIBUTION'
  | 'CABLE'

export type CatalogLoadErrorCode =
  | 'NETWORK'
  | 'TIMEOUT'
  | 'SERVER'

export type CatalogEmptyReason =
  | 'CITY_REQUIRED'
  | 'CITY_UNAVAILABLE'
  | 'SEARCH'
  | 'FILTER'

export interface InspectionCatalogQuery {
  keyword: string
  category: CatalogCategory
  sort: CatalogSort
  page: number
  size: number
}

export type InspectionCatalogPrice = InspectionServicePrice

export const EMPTY_CATALOG_FILTER_OPTIONS: CatalogFilterOptions = {
  categories: [...CATALOG_CATEGORIES],
  serviceMethods: [],
  availability: [],
  priceModes: [],
  sorts: [
    'COMPREHENSIVE',
    'DISTANCE_ASC',
    'PRICE_ASC',
    'PRICE_DESC',
  ],
  supportsReportFilter: false,
}

export interface InspectionCatalogContent {
  services: InspectionCatalogService[]
}

export const EMPTY_CATALOG_CONTENT: InspectionCatalogContent = {
  services: [],
}

export const DEFAULT_CATALOG_QUERY: InspectionCatalogQuery = {
  keyword: '',
  category: 'ALL',
  sort: 'COMPREHENSIVE',
  page: 1,
  size: CATALOG_PAGE_SIZE,
}

const CATALOG_SORTS: readonly CatalogSort[] = [
  'COMPREHENSIVE',
  'DISTANCE_ASC',
  'PRICE_ASC',
  'PRICE_DESC',
]

const CATALOG_CATEGORY_CODES = new Set<string>(
  CATALOG_CATEGORIES.map((category) => category.code),
)

export function normalizeCatalogEntry(
  categoryCode: string | undefined,
): { accepted: boolean; category: CatalogCategory } {
  if (!categoryCode || categoryCode === 'POWER') {
    return {
      accepted: true,
      category: 'ALL',
    }
  }

  return {
    accepted: false,
    category: 'ALL',
  }
}

export function normalizeCatalogRouteEntry(
  categoryCode: string | undefined,
): { accepted: boolean; category: CatalogTopLevelCategory } {
  if (!categoryCode) {
    return {
      accepted: true,
      category: 'ALL',
    }
  }

  if (CATALOG_CATEGORY_CODES.has(categoryCode)) {
    return {
      accepted: true,
      category: categoryCode as CatalogTopLevelCategory,
    }
  }

  return {
    accepted: false,
    category: 'ALL',
  }
}

export function normalizeCatalogQuery(input: {
  keyword?: string
  category?: string
  sort?: string
}): InspectionCatalogQuery {
  return {
    ...DEFAULT_CATALOG_QUERY,
    keyword: normalizeKeyword(input.keyword ?? ''),
    category: CATALOG_CATEGORY_CODES.has(input.category ?? '')
      ? (input.category as CatalogCategory)
      : 'ALL',
    sort: CATALOG_SORTS.includes(input.sort as CatalogSort)
      ? (input.sort as CatalogSort)
      : 'COMPREHENSIVE',
  }
}

export function resolveCatalogEmptyReason(input: {
  hasCity: boolean
  keyword: string
  category: CatalogCategory
  hasFilters: boolean
}): CatalogEmptyReason {
  if (!input.hasCity) {
    return 'CITY_REQUIRED'
  }

  if (input.keyword.trim()) {
    return 'SEARCH'
  }

  if (input.category !== 'ALL' || input.hasFilters) {
    return 'FILTER'
  }

  return 'CITY_UNAVAILABLE'
}

export function getCatalogLoadErrorCopy(
  code: CatalogLoadErrorCode,
): { title: string; description: string } {
  if (code === 'TIMEOUT') {
    return {
      title: '请求超时',
      description: '网络响应时间过长，请稍后重试',
    }
  }

  if (code === 'NETWORK') {
    return {
      title: '网络不可用',
      description: '请检查网络连接后重试',
    }
  }

  return {
    title: '服务暂时不可用',
    description: '服务器开小差了，请稍后重试',
  }
}

export function applyCatalogSearch(
  query: InspectionCatalogQuery,
  keyword: string,
): InspectionCatalogQuery {
  return {
    ...query,
    keyword: normalizeKeyword(keyword),
    page: 1,
  }
}

export function applyCatalogCategory(
  query: InspectionCatalogQuery,
  category: CatalogCategory,
): InspectionCatalogQuery {
  return {
    ...query,
    category,
    page: 1,
  }
}

export function applyCatalogSort(
  query: InspectionCatalogQuery,
  sort: CatalogSort,
  hasValidLocation: boolean,
): {
  query: InspectionCatalogQuery
  fallbackReason?: string
} {
  if (sort === 'DISTANCE_ASC' && !hasValidLocation) {
    return {
      query: {
        ...query,
        sort: 'COMPREHENSIVE',
        page: 1,
      },
      fallbackReason: '需要位置权限才能按距离排序',
    }
  }

  return {
    query: {
      ...query,
      sort,
      page: 1,
    },
  }
}

export function selectCatalogServices(
  services: readonly InspectionCatalogService[],
  query: InspectionCatalogQuery,
): InspectionCatalogService[] {
  const normalizedKeyword = query.keyword.toLocaleLowerCase()
  const filtered = services.filter((service) => {
    const categoryMatches =
      query.category === 'ALL' || service.category === query.category
    const searchableText = [
      service.title,
      service.description,
      service.categoryLabel,
      ...service.tags,
    ]
      .join(' ')
      .toLocaleLowerCase()

    return (
      categoryMatches &&
      (!normalizedKeyword || searchableText.includes(normalizedKeyword))
    )
  })

  return [...filtered].sort((left, right) => {
    if (query.sort === 'DISTANCE_ASC') {
      const distanceDifference =
        (left.distanceKm ?? Number.POSITIVE_INFINITY) -
        (right.distanceKm ?? Number.POSITIVE_INFINITY)

      return distanceDifference || compareServiceIds(left, right)
    }

    if (query.sort === 'PRICE_ASC') {
      return compareServicePrices(left, right, 'ASC')
    }

    if (query.sort === 'PRICE_DESC') {
      return compareServicePrices(left, right, 'DESC')
    }

    return (
      (left.rank ?? Number.MAX_SAFE_INTEGER) -
        (right.rank ?? Number.MAX_SAFE_INTEGER) ||
      compareServiceIds(left, right)
    )
  })
}

export function mergeCatalogPage(
  current: readonly InspectionCatalogService[],
  incoming: readonly InspectionCatalogService[],
  hasMore: boolean,
): {
  services: InspectionCatalogService[]
  hasMore: boolean
} {
  const servicesById = new Map(
    [...current, ...incoming].map((service) => [service.id, service]),
  )

  return {
    services: [...servicesById.values()],
    hasMore,
  }
}

export function resolveCatalogContent(
  environment: string,
  developmentContent: InspectionCatalogContent,
): InspectionCatalogContent {
  return environment === 'development'
    ? developmentContent
    : EMPTY_CATALOG_CONTENT
}

function normalizeKeyword(keyword: string): string {
  return keyword.trim().slice(0, 50)
}

function priceForSorting(service: InspectionCatalogService): number {
  return service.price.mode === 'PROJECT_QUOTE'
    ? Number.POSITIVE_INFINITY
    : (service.price.startingAmountMinor ??
        Number.POSITIVE_INFINITY)
}

function compareServicePrices(
  left: InspectionCatalogService,
  right: InspectionCatalogService,
  direction: 'ASC' | 'DESC',
): number {
  const leftPrice = priceForSorting(left)
  const rightPrice = priceForSorting(right)

  if (!Number.isFinite(leftPrice) || !Number.isFinite(rightPrice)) {
    if (Number.isFinite(leftPrice)) {
      return -1
    }

    if (Number.isFinite(rightPrice)) {
      return 1
    }

    return compareServiceIds(left, right)
  }

  const difference =
    direction === 'ASC'
      ? leftPrice - rightPrice
      : rightPrice - leftPrice

  return difference || compareServiceIds(left, right)
}

function compareServiceIds(
  left: InspectionCatalogService,
  right: InspectionCatalogService,
): number {
  return left.id.localeCompare(right.id)
}
