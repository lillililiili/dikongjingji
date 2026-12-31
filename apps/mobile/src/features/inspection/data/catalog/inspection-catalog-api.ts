import type {
  InspectionPortalCategory,
  InspectionPortalContent,
  InspectionPortalHotService,
} from '../../domain/inspection-portal-content'
import { resolveBusinessMediaUrl } from '../../../../shared/http/business-media'
import {
  priceModesForFilter,
  type CatalogFilterOptions,
  type CatalogFilterValue,
  type CatalogPosition,
  type CatalogPriceMode,
  type InspectionCatalogContent,
  type InspectionCatalogQuery,
  type InspectionCatalogService,
} from '../../presentation/catalog/model/inspection-catalog'

function isDrone(code: string) {
  return code === 'UAV' || code === 'DRONE'
}

export interface InspectionCatalogHttpClient {
  request<T>(input: { url: string; method: 'GET' }): Promise<T>
}

export interface CatalogSearchInput {
  cityCode: string
  query: InspectionCatalogQuery
  filters: CatalogFilterValue
  /** Sent only with the distance sort; the server needs it for nothing else. */
  position: CatalogPosition | null
  page: number
  size: number
}

interface CatalogPageDto {
  hasMore: boolean
  items: CatalogServiceDto[]
}

interface CatalogServiceDto {
  serviceId: string
  category: { code: string; name: string }
  name: string
  summary: string
  coverImage: { url: string } | null
  features: Array<{ code: string; name: string }>
  price: {
    mode: string
    startingAmountMinor?: number | null
    unitLabel?: string | null
  }
  priceNote?: string | null
  completedCount?: number | null
  distanceMeters?: number | null
  /** Catalog contract 1.4.0: the provider organisation; null when it is no longer an active provider. */
  providerName?: string | null
}

interface CodeNameDto {
  code: string
  name: string
}

interface CategoryDto extends CodeNameDto {
  subtitle?: string | null
}

interface PortalInfoItemDto {
  code: string
  title: string
  subtitle?: string | null
}

interface PortalDto {
  hero: {
    title: string
    highlightedText?: string | null
    subtitle: string
    sellingPoints: string[]
    image?: { url: string } | null
  }
  categories: CategoryDto[]
  guarantees: PortalInfoItemDto[]
  hotServices: CatalogServiceDto[]
  processSteps: PortalInfoItemDto[]
}

interface FilterOptionsDto {
  categories: CategoryDto[]
  serviceMethods: CodeNameDto[]
  priceModes: CodeNameDto[]
  sorts: string[]
  supportsReportFilter?: boolean
}

const CITY_NOT_ENABLED_CODE = 'INS_CATALOG_CITY_NOT_ENABLED'
const PORTAL_CATEGORY_IMAGES: Record<string, string> = {
  POWER: '/static/images/inspection/category-power.webp',
  PHOTOVOLTAIC: '/static/images/inspection/category-photovoltaic.webp',
  OIL_GAS: '/static/images/inspection/category-oil-gas.webp',
  THERMAL: '/static/images/inspection/category-thermal.webp',
  PARK: '/static/images/inspection/category-park.webp',
  EQUIPMENT: '/static/images/inspection/category-equipment.webp',
  PERIODIC: '/static/images/inspection/category-periodic.webp',
}

function serviceImage(service: CatalogServiceDto): string {
  return resolveBusinessMediaUrl(service.coverImage?.url) ?? ''
}

export function toCatalogService(service: CatalogServiceDto): InspectionCatalogService {
  const amountFen = service.price.startingAmountMinor ?? undefined
  return {
    id: service.serviceId,
    category: service.category.code,
    categoryLabel: service.category.name,
    title: service.name,
    description: service.summary,
    ...(service.providerName ? { providerName: service.providerName } : {}),
    tags: service.features.map((feature) => feature.name),
    imageUrl: serviceImage(service),
    ...(typeof service.completedCount === 'number'
      ? { completedCount: service.completedCount }
      : {}),
    price: {
      mode: service.price.mode === 'PROJECT_QUOTE'
        ? 'PROJECT_QUOTE'
        : 'STARTING_PRICE',
      ...(amountFen === undefined ? {} : { amountFen }),
      ...(service.price.unitLabel ? { unitLabel: service.price.unitLabel } : {}),
    },
    ...(service.priceNote ? { priceNote: service.priceNote } : {}),
    ...(typeof service.distanceMeters === 'number'
      ? { distanceMeters: service.distanceMeters }
      : {}),
  }
}

function toPortalCategory(category: CategoryDto): InspectionPortalCategory {
  const code = category.code
  return {
    code,
    name: category.name,
    subtitle: category.subtitle ?? '',
    imageUrl: PORTAL_CATEGORY_IMAGES[code] ?? '',
  }
}

function priceLabel(service: CatalogServiceDto): string {
  const amount = service.price.startingAmountMinor
  if (service.price.mode === 'PROJECT_QUOTE' || amount == null) return '按项目报价'
  return `¥${Math.round(amount / 100)}${service.price.unitLabel ? `/${service.price.unitLabel}` : ''}`
}

function toHotService(service: CatalogServiceDto): InspectionPortalHotService {
  return {
    id: service.serviceId,
    categoryCode: service.category.code,
    title: service.name,
    tag: service.category.name,
    ...(service.providerName ? { providerName: service.providerName } : {}),
    imageUrl: serviceImage(service),
    priceLabel: priceLabel(service),
  }
}

function isCityNotEnabled(error: unknown): boolean {
  return error instanceof Error
    && (error as { code?: unknown }).code === CITY_NOT_ENABLED_CODE
}

function searchUrl(input: CatalogSearchInput): string {
  const { query, filters, position } = input
  const parameters: Array<[string, string]> = [['cityCode', input.cityCode]]
  if (query.keyword) parameters.push(['keyword', query.keyword])
  if (query.category !== 'ALL') parameters.push(['categoryCode', query.category])
  if (filters.method !== 'ALL') parameters.push(['serviceMethods', filters.method])
  for (const mode of priceModesForFilter(filters.priceMode)) {
    parameters.push(['priceModes', mode])
  }
  if (filters.includesReport) parameters.push(['includesReport', 'true'])
  parameters.push(['sort', query.sort])
  if (query.sort === 'DISTANCE_ASC' && position) {
    parameters.push(['latitude', String(position.latitude)])
    parameters.push(['longitude', String(position.longitude)])
  }
  parameters.push(['page', String(input.page)], ['size', String(input.size)])
  return `/api/v1/inspection/services?${parameters
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&')}`
}

export function createInspectionCatalogApi(http: InspectionCatalogHttpClient) {
  return {
    /** One page of the city's services matching the customer's conditions, in the server's order. */
    async searchServices(input: CatalogSearchInput): Promise<InspectionCatalogContent> {
      try {
        const page = await http.request<CatalogPageDto>({
          url: searchUrl(input),
          method: 'GET',
        })
        return {
          services: page.items.map(toCatalogService),
          hasMore: page.hasMore,
          cityClosed: false,
        }
      } catch (error) {
        // "This city has no inspection service" is an answer, not a failure: the page shows
        // its own state for it instead of the network error.
        if (isCityNotEnabled(error)) {
          return { services: [], hasMore: false, cityClosed: true }
        }
        throw error
      }
    },

    async loadFilterOptions(cityCode: string): Promise<CatalogFilterOptions> {
      const options = await http.request<FilterOptionsDto>({
        url: `/api/v1/inspection/filters?cityCode=${encodeURIComponent(cityCode)}`,
        method: 'GET',
      })
      return {
        categories: options.categories.map(({ code, name }) => ({ code, label: name })),
        serviceMethods: options.serviceMethods
          .map(({ code, name }) => ({ code, label: name }))
          .sort((a, b) => Number(isDrone(b.code)) - Number(isDrone(a.code))),
        priceModes: options.priceModes.map(({ code }) => code as CatalogPriceMode),
        supportsDistanceSort: options.sorts.includes('DISTANCE_ASC'),
        supportsReportFilter: options.supportsReportFilter === true,
      }
    },

    async loadPortal(
      cityCode: string,
      options: { homeFeatured?: boolean } = {},
    ): Promise<InspectionPortalContent> {
      let portal: PortalDto
      try {
        portal = await http.request<PortalDto>({
          url: `/api/v1/inspection/portal?cityCode=${encodeURIComponent(cityCode)}${options.homeFeatured ? '&homeFeatured=true' : ''}`,
          method: 'GET',
        })
      } catch (error) {
        if (!isCityNotEnabled(error)) throw error
        return {
          hero: null,
          categories: [],
          guarantees: [],
          hotServices: [],
          processSteps: [],
        }
      }

      return {
        hero: {
          title: portal.hero.title,
          accent: portal.hero.highlightedText ?? '',
          description: portal.hero.subtitle,
          highlights: portal.hero.sellingPoints,
          imageUrl: resolveBusinessMediaUrl(portal.hero.image?.url) ?? '',
        },
        categories: portal.categories.map(toPortalCategory),
        guarantees: portal.guarantees.map((item) => ({
          code: item.code,
          title: item.title,
          description: item.subtitle ?? '',
          icon: '',
          tone: 'green',
        })),
        hotServices: portal.hotServices.map(toHotService),
        processSteps: portal.processSteps.map((step) => ({
          code: step.code,
          title: step.title,
          ...(step.subtitle ? { description: step.subtitle } : {}),
          icon: '',
        })),
      }
    },
  }
}
