import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'
import type { PublishStatus } from '@/core/ops/ops-common'

export const publishableTypes = { RECORDED_DEMO: '录播演示', COURSE_TRIAL: '课程试听' } as const
export const types = { ...publishableTypes, SOFTWARE_TRIAL: '软件试用（历史）' } as const
export type ItemType = keyof typeof types
export type ItemStatus = PublishStatus
export type Choice = { id: string, name: string, mediaUrl?: string|null }
export interface ExperienceForm {
  type: ItemType
  title: string
  summary: string
  coverUrl: string
  loginRequired: boolean
  sortOrder: number
  status: ItemStatus
  version: number | null
  productId: string | null
  trialMinutes: number | null
  videoUrl: string
  courseId: string | null
}
export interface OnlineItem extends Omit<ExperienceForm, 'summary'|'coverUrl'|'videoUrl'|'version'> {
  id: string
  summary: string | null
  coverUrl: string | null
  videoUrl: string | null
  version: number
  productName: string | null
  courseName: string | null
  deletable: boolean
}
export function formFor(item: OnlineItem | null): ExperienceForm {
  return { type: item?.type ?? 'RECORDED_DEMO', title: item?.title ?? '', summary: item?.summary ?? '',
    coverUrl: item?.coverUrl ?? '', loginRequired: item?.loginRequired ?? false, sortOrder: item?.sortOrder ?? 0,
    status: item?.status ?? 'DRAFT', version: item?.version ?? null, productId: item?.productId ?? null,
    trialMinutes: item?.trialMinutes ?? null,
    videoUrl: item?.videoUrl ?? '', courseId: item?.courseId ?? null }
}
export function onlineExperienceApi(http: ApiClient) {
  const path = '/api/v1/ops/experience-items'
  return {
    list: (f: {keyword: string, status: string, type: string}, page: number, size: number) =>
      http.get<Page<OnlineItem>>(path, { keyword: f.keyword || undefined, status: f.status || undefined, type: f.type || undefined, page, size }),
    get: (id: string) => http.get<OnlineItem>(path + '/' + id),
    choices: (kind: 'PRODUCT'|'COURSE'|'VIDEO', keyword: string) => http.get<Choice[]>(path+'/choices/'+kind,{ keyword }),
    removeDraft: (id: string, version: number) => http.delete<void>(path+'/'+encodeURIComponent(id), { query: { version } }),
    save: (id: string, form: ExperienceForm, previousCourseId: string | null) => http.put<OnlineItem>(path+'/'+id, { ...form, previousCourseId }),
  }
}
