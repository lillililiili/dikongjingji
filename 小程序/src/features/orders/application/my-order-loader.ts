import { loadMoreMerged, type MergedSource } from '../../../shared/list/merged-pages'

import type { Enrollment, EnrollmentStatus } from '../../activity/domain/enrollment'
import type { VenueBooking, VenueBookingBucket } from '../../experience/domain/venue-booking'
import type {
  InspectionOrderFilter,
  InspectionOrderSummary,
} from '../../inspection/domain/service-flow/order-center'
import type { RentalOrder, RentalOrderStatus } from '../../rental/domain/rental'
import type { ServiceOrderStatus, ServiceOrderSummary } from '../../serviceorder/domain/service-order'
import type { TradeOrder, TradeOrderTab } from '../../trade/domain/trade-order'
import {
  MY_ORDER_KEYS,
  enrollItem,
  goodsItem,
  inspectionItem,
  isCompleteSource,
  rentalItem,
  serviceItem,
  venueItem,
  type MyOrderItem,
  type MyOrderSource,
} from './my-order-sources'

interface Page<T> {
  items: T[]
  hasMore: boolean
}

// The existing list calls, as each module's API client offers them. Inspection orders read the
// access token through the inspection client itself.
export interface MyOrderApis {
  goods(token: string, tab: TradeOrderTab, page: number, size: number): Promise<Page<TradeOrder>>
  rental(token: string, status: RentalOrderStatus | null, page: number, size: number): Promise<Page<RentalOrder>>
  inspection(stage: InspectionOrderFilter, page: number, size: number): Promise<Page<InspectionOrderSummary>>
  service(token: string, status: ServiceOrderStatus | null, page: number, size: number): Promise<Page<ServiceOrderSummary>>
  enroll(token: string, bucket: EnrollmentStatus, page: number, size: number): Promise<Page<Enrollment>>
  venue(token: string, bucket: VenueBookingBucket, page: number, size: number): Promise<Page<VenueBooking>>
}

// A paged source is read this many at a time; a complete one with the servers' largest page.
export const MY_ORDER_PAGE_SIZE = 10
export const COMPLETE_PAGE_SIZE = 50
// Limit how much the ordinary list preloads to sort sources by the order date.
export const COMPLETE_MAX_PAGES = 20

async function fetchOne(apis: MyOrderApis, token: string, source: MyOrderSource, page: number, size: number): Promise<Page<MyOrderItem>> {
  switch (source.kind) {
    case 'GOODS': {
      const loaded = await apis.goods(token, source.tab, page, size)
      return { items: loaded.items.map(goodsItem), hasMore: loaded.hasMore }
    }
    case 'RENTAL': {
      const loaded = await apis.rental(token, source.status, page, size)
      return { items: loaded.items.map(rentalItem), hasMore: loaded.hasMore }
    }
    case 'INSPECTION': {
      const loaded = await apis.inspection(source.stage, page, size)
      return { items: loaded.items.map(inspectionItem), hasMore: loaded.hasMore }
    }
    case 'SERVICE': {
      const loaded = await apis.service(token, source.status, page, size)
      return { items: loaded.items.map(serviceItem), hasMore: loaded.hasMore }
    }
    case 'ENROLL': {
      const loaded = await apis.enroll(token, source.bucket, page, size)
      return { items: loaded.items.map(enrollItem), hasMore: loaded.hasMore }
    }
    case 'VENUE': {
      const loaded = await apis.venue(token, source.bucket, page, size)
      return { items: loaded.items.map(venueItem), hasMore: loaded.hasMore }
    }
  }
}

/** Search reads the history only after the user types, including orders older than the regular list preload. */
export async function loadEveryMyOrder(
  apis: MyOrderApis,
  token: string,
  sources: MyOrderSource[],
  isCurrent: () => boolean = () => true,
): Promise<MyOrderItem[]> {
  let active = true
  async function readSource(source: MyOrderSource): Promise<MyOrderItem[]> {
    const items = new Map<string, MyOrderItem>()
    for (let page = 1; active && isCurrent(); page += 1) {
      const loaded = await fetchOne(apis, token, source, page, COMPLETE_PAGE_SIZE)
      const previousCount = items.size
      for (const item of loaded.items) {
        if (!items.has(item.id)) items.set(item.id, item)
      }
      if (!loaded.hasMore) break
      // A stalled or empty non-final page cannot establish that an older order does not exist.
      if (items.size === previousCount) throw new Error('ORDER_SEARCH_PAGINATION_STALLED')
    }
    return Array.from(items.values())
  }
  try {
    const pages = await Promise.all(sources.map(readSource))
    const orders = new Map<string, MyOrderItem>()
    for (const page of pages) {
      for (const item of page) {
        if (!orders.has(item.id)) orders.set(item.id, item)
      }
    }
    return Array.from(orders.values())
  } finally {
    active = false
  }
}

export async function fetchMyOrderPage(apis: MyOrderApis, token: string, source: MyOrderSource, page: number): Promise<MergedSource<MyOrderItem>> {
  const history = isCompleteSource(source)
  const size = history ? COMPLETE_PAGE_SIZE : MY_ORDER_PAGE_SIZE
  // Only the first load prefetches history. Later loads resume at the next actual server page.
  const lastPage = history && page === 1 ? COMPLETE_MAX_PAGES : page
  const items: MyOrderItem[] = []
  for (let current = page; ; current += 1) {
    const loaded = await fetchOne(apis, token, source, current, size)
    if (loaded.hasMore && !loaded.items.length) throw new Error('ORDER_PAGINATION_STALLED')
    items.push(...loaded.items)
    if (!loaded.hasMore || current === lastPage) return { items, hasMore: loaded.hasMore, page: current }
  }
}

// The merge uses each unfinished source's oldest loaded order as its boundary.
function sortPendingHistory(sources: MyOrderSource[], pages: MergedSource<MyOrderItem>[]) {
  return pages.map((page, index) => page.hasMore && isCompleteSource(sources[index])
    ? { ...page, items: [...page.items].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)) }
    : page)
}

export async function loadFirstMyOrderPages(
  apis: MyOrderApis,
  token: string,
  sources: MyOrderSource[],
): Promise<MergedSource<MyOrderItem>[]> {
  const pages = await Promise.all(sources.map((source) => fetchMyOrderPage(apis, token, source, 1)))
  return sortPendingHistory(sources, pages)
}

export async function loadMoreMyOrders(
  apis: MyOrderApis,
  token: string,
  sources: MyOrderSource[],
  loaded: MergedSource<MyOrderItem>[],
): Promise<MergedSource<MyOrderItem>[]> {
  const pages = await loadMoreMerged(loaded, MY_ORDER_KEYS, (index, page) => fetchMyOrderPage(apis, token, sources[index], page))
  return sortPendingHistory(sources, pages)
}
