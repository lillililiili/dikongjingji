import { publicRequest, resolvePublicApiUrl } from '@/shared/http/public-api-request'
import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { createBookingUuid } from '@/features/inspection/application/service-flow/booking-crypto'
import { ACTIVITY_PREVIEW_ENABLED } from './application/activity-preview'
import type { Cup, Desk, Entry } from '../../../../shared/contest'
export * from '../../../../shared/contest'

export const contestEnabled = ACTIVITY_PREVIEW_ENABLED
export const requestId = createBookingUuid
export const accountToken = () => getBookingAuthContext().getAccessToken()
export const signIn = (url: string) => uni.redirectTo({ url: buildInspectionLoginUrl(url) })
export const cupPage = '/pages/activity/cup'
export const cupUrl = (view = 'home', id = '', activityId = '', sessionId = '') => cupPage + '?view=' + encodeURIComponent(view)
  + (id ? '&id=' + encodeURIComponent(id) : '') + (activityId ? '&activityId=' + encodeURIComponent(activityId) : '')
  + (sessionId ? '&sessionId=' + encodeURIComponent(sessionId) : '')

export function goCup(view = 'home', id = '', activityId = '', sessionId = '') {
  const url = cupUrl(view, id, activityId, sessionId)
  const auth = !accountToken() && ['apply','record','claim'].includes(view)
  uni.navigateTo({ url: auth ? buildInspectionLoginUrl(url) : url })
}
export async function competition<T>(action:string, form?:Record<string, unknown>):Promise<T> {
  const token = action.startsWith('event?') ? null : accountToken()
  if (!contestEnabled) throw Error('赛事服务暂未开放')
  if (!token && !action.startsWith('event?')) throw Object.assign(new Error('请登录后继续'), { status:401 })
  return publicRequest<T>({
    url: '/api/v1/contests/' + action,
    method: form ? 'POST' : 'GET',
    data: form,
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  })
}
async function prepare(event:Cup) {
  const files = [event.rules, event.background, ...event.pictures, ...event.reports.map(row => row[2])]
  event.signed = {}
  for (const path of files) {
    if (/^\/api\/v1\/contest-files\/[0-9a-f-]{36}$/.test(path)) event.signed[path] = await resolvePublicApiUrl(path)
  }
}
export async function readEvent(activityId:string, cityCode='', rulePages=false) {
  const data = await competition<{event:Cup}>('event?activityId='+encodeURIComponent(activityId)
    +(cityCode?'&cityCode='+encodeURIComponent(cityCode):'')+(rulePages?'&rulePages=true':''))
  const event = data.event
  await prepare(event)
  // Resolve only page URLs belonging to this rule attachment, using this build's API origin.
  const original = event.signed?.[event.rules]
  event.pages = rulePages && original && Array.isArray(event.pages)
    ? event.pages.filter((p, i) => p.number === i + 1 && p.src === event.rules + '?page=' + p.number)
      .map(p => ({ number: p.number, src: original + '?page=' + p.number }))
    : []
  return event
}
export async function myTeams(id='') {
  const data = await competition<Desk>('mine'+(id?'?id='+encodeURIComponent(id):''))
  if (data.event) await prepare(data.event)
  for (const row of data.items) {
    const bg = row.printing?.background
    if (bg && row.printing && /^\/api\/v1\/contest-files\/[0-9a-f-]{36}$/.test(bg)) row.printing.background = await resolvePublicApiUrl(bg)
  }
  return data
}
export const category=(r:Entry)=>r.status==='已取消'?'CANCELLED':['已发布','已撤回'].includes(r.status)?'FINISHED':'UPCOMING'

// Only the platform's attachment endpoint and reports approved by the server are passed here.
export function visitContestMedia(url:string) {
  if (!/^https:\/\//.test(url) && !/^http:\/\/[^/]+\/api\/v1\/contest-files\/[0-9a-f-]{36}$/.test(url)) {
    uni.showToast({title:'地址无效，请重试',icon:'none'})
    return
  }
  // #ifdef H5
  window.open(url,'_blank','noopener,noreferrer')
  // #endif
  // #ifdef APP-PLUS
  plus.runtime.openURL(url, () => uni.showToast({title:'无法打开，请重试',icon:'none'}))
  // #endif
}
