import { ApiRequestError, publicRequest } from '@/shared/http/public-api-request'
import { resolveBusinessMediaUrl } from '@/shared/http/business-media'
import { SOCIETY_PREVIEW_ENABLED } from '@/features/society/application/society-preview'

const labels = { LEADER: '学会领导', COUNCIL: '理事单位', UNIT: '会员单位', PERSON: '个人会员' } as const
export const kinds = Object.values(labels)
export type Kind = typeof kinds[number]
export const person = (kind: Kind) => kind === '学会领导' || kind === '个人会员'

export interface Entry {
  id: string
  kind: Kind
  name: string
  role: string
  org: string
  intro: string
  logo: string
}
export interface Profile {
  id: string
  name: string
  province: string
  cityCode: string
  city: string
  intro: string
  contact: string
  logo: string
  members: Entry[]
  hit?: Entry
}
export interface Area { code: string; name: string; province: string }
type Member = Omit<Entry, 'kind'> & { kind: keyof typeof labels }
type Row = Omit<Profile, 'members' | 'hit'> & { members: Member[]; hit?: Member }
type Page = { items: Row[]; cities: Area[]; total: number; page: number; size: number }

export function region(s: Profile) {
  return s.city && s.city !== s.province ? s.province + ' · ' + s.city : s.province
}
export function back() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else uni.reLaunch({ url: '/pages/home/index' })
}
function member(row: Member): Entry {
  return { ...row, kind: labels[row.kind], logo: resolveBusinessMediaUrl(row.logo) || '' }
}
function profile(row: Row): Profile {
  return { ...row, logo: resolveBusinessMediaUrl(row.logo) || '', members: row.members.map(member),
    hit: row.hit ? member(row.hit) : undefined }
}
export async function loadDirectory(filter: { q: string; province: string; city: string; near: string }, page: number) {
  if (!SOCIETY_PREVIEW_ENABLED) return { items: [], cities: [], total: 0, page }
  const query = Object.entries(filter).filter(([, v]) => v).map(([k, v]) => k + '=' + encodeURIComponent(v))
  query.push('page=' + page)
  const data = await publicRequest<Page>({ method: 'GET', url: '/api/v1/societies?' + query.join('&') })
  return { ...data, items: data.items.map(profile) }
}
export async function loadProfile(id: string) {
  if (!SOCIETY_PREVIEW_ENABLED || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return
  try {
    return profile(await publicRequest<Row>({ method: 'GET', url: '/api/v1/societies/' + id }))
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return
    throw error
  }
}
