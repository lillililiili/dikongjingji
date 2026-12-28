import { createPagedListLoader, emptyPagedList, type PagedListState } from '@/shared/list/paged-list-loader'
import { ACTIVITY_PAGE_SIZE, type ActivityCard, type ActivityListQuery, type ActivityPage } from '../domain/activity'

export type ActivityListState = PagedListState<ActivityCard>
export const EMPTY_ACTIVITY_LIST: ActivityListState = emptyPagedList()

export function createActivityListLoader(options: {
  loadPage(query: ActivityListQuery, page: number, size: number): Promise<ActivityPage>
  getState(): ActivityListState
  setState(state: ActivityListState): void
  pageSize?: number
}) {
  return createPagedListLoader<ActivityListQuery, ActivityCard>({
    ...options,
    keyOf: card => card.activityId,
    pageSize: options.pageSize ?? ACTIVITY_PAGE_SIZE,
  })
}
