import { PARTNERS_PREVIEW_ENABLED } from './application/partners-preview'
import { getBookingAuthContext, sameBookingRequestOwner } from '../inspection/application/service-flow/booking-auth-context'
import { publicRequest } from '../inspection/data/service-flow/uni-booking-http-client'

export const partnerRoute = '/pages/partners/index'
export const token = () => getBookingAuthContext().getAccessToken()
export interface City { code:string; name:string; province:string; opened:boolean }
export interface Resource { id:string; version:number; name:string; kind:string; summary:string; cityCode:string }
export interface RecordItem {
  id:string; version:number; kind:string; cityName:string; source:string; contact:string; phone:string
  status:string; intro:string; company:string; history:{ version:number; status:string; reply:string; updated:string }[]
}
export interface Intent {
  kind:string; cityCode:string; contact:string; phone:string; intro:string; company:string; consent:boolean
}
export function validForm(form: Intent) {
  if (!form.cityCode) return '请选择意向城市'
  if (!form.contact.trim()) return '请填写联系人'
  if (!/^1[3-9][0-9]{9}$/.test(form.phone.trim())) return '请填写正确的手机号码'
  if (!form.intro.trim()) return '请填写合作计划'
  if (!form.consent) return '请同意平台就本次申请联系您'
  return ''
}

export function assertSession(owner:string|null) {
  if (!owner || !sameBookingRequestOwner(owner,token())) throw new Error('登录账号已变更，请重新打开合作中心')
}
async function request<T>(path:string, owner?:string|null, data?:object) {
  if (!PARTNERS_PREVIEW_ENABLED) throw new Error('合作中心暂未开放')
  if (owner !== undefined) assertSession(owner)
  const result=await publicRequest<T>({
    url:'/api/v1/partners/'+path,method:data?'POST':'GET',data,
    headers:owner ? {Authorization:'Bearer '+token()} : {},
  })
  if (owner !== undefined) assertSession(owner)
  return result
}
export const home = (city:string) => request<{cities:City[];resources:Resource[]}>('home?cityCode='+encodeURIComponent(city))
export const mine = (owner:string|null,page:number,focus:string) =>
  request<{items:RecordItem[];hasMore:boolean}>('mine?page='+page+(focus?'&focus='+encodeURIComponent(focus):''),owner)
export const applyFor = (owner:string|null,form:Intent,commandId:string,resource?:Resource) =>
  request('apply',owner,{...form,commandId,resourceId:resource?.id,resourceVersion:resource?.version})
export const supplement = (owner:string|null,item:RecordItem,reply:string) =>
  request('supplement',owner,{id:item.id,version:item.version,reply:reply.trim()})

// 只接受部署时指定的工作台注册入口，不将客户令牌或意向资料传给工作台。
export function signupUrl(configured = import.meta.env.VITE_PARTNER_SIGNUP_URL || '', dev = import.meta.env.DEV) {
  const value = configured.trim()
  if (/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/signup$/i.test(value)) return value
  if (dev && /^http:\/\/(127\.0\.0\.1|localhost):[0-9]{1,5}\/signup$/.test(value)) return value
  return dev && !value ? 'http://127.0.0.1:17430/signup' : ''
}
