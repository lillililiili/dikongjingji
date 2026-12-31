import { createBookingUuid } from '../inspection/application/service-flow/booking-crypto'
import { publicRequest } from '../inspection/data/service-flow/uni-booking-http-client'
import { findDemandFormError, toDemandDraftInput, type DemandForm } from '../demand/application/demand-form'
import type { DemandDraftInput } from '../demand/domain/demand'
import { captureOwner, headers, pilot, queryString, token } from './circle-api'
import { CREW_PREVIEW_ENABLED } from './application/circle-preview'

export interface Member { name:string; userId?:string; license?:string; skills:string[]; active:boolean; bio:string }
export interface Crew {
  id:string; demandId:string; orderId?:string; reservationId?:string; taskId?:string
  taskKind:'DEMAND'|'VISIT'|'FLIGHT'; taskLabel:string
  status:'WAIT'|'OK'|'CHANGE'|'REVIEW'; label:string; company:string; name:string; city:string
  scope:string; count:number; team:string; reason:string; pilot:Member; candidate?:Member
  history:{text:string;at:string}[]; rev:number; canEdit:boolean; canRespond:boolean
  canCoordinate:boolean; closed:boolean; progress:string
}
export interface Crews {
  role:'pilot'|'customer'; items:Crew[]; page:number; size:number; total:number; hasMore:boolean; pendingCount:number
}
export interface CrewSource { userId?:string; postId?:string }
export interface Options {
  name:string; providerName:string; canInvite:boolean
  post?:{title:string;body:string;cityCode:string;budget:string;workTime:string}
}
export interface CrewQuery { demandId?:string; orderId?:string; reservationId?:string; taskId?:string }
export type Job = 'AERIAL' | 'SURVEY' | 'INSPECTION'
export type CrewAction = 'accept' | 'reject' | 'unavailable'
const methods = { AERIAL:'UAV_AERIAL', SURVEY:'UAV_SURVEY', INSPECTION:'UAV' } as const
export function toCrewDemand(form:DemandForm):DemandDraftInput {
  const error = findDemandFormError(form)
  if (error) throw new Error(error.message)
  if (!(form.type in methods)) throw new Error('请选择无人机巡检、航拍或测绘')
  return { ...toDemandDraftInput(form), serviceMethod:methods[form.type as Job] }
}
export function crewSource(args:CrewSource):CrewSource {
  if (!!args.postId === !!args.userId) throw new Error('请选择一张工作名片或一条本人公开帖子')
  return args.postId ? { postId:args.postId } : { userId:args.userId }
}
export function canProceed(rows:Crew[]) {
  return rows.every(row => row.status === 'OK' && !row.closed)
}

// Work assignments always use the signed-in account. A circle grant cannot represent a pilot at work.
async function crew<T>(endpoint:string, params:string, data?:Record<string,unknown>, key?:string) {
  if (!CREW_PREVIEW_ENABLED) throw new Error('作业邀请暂未开放')
  const owner = captureOwner()
  const auth = token()
  if (!auth) throw new Error('请先登录')
  if (pilot && (endpoint === 'options' || endpoint === 'create')) throw new Error('请使用客户版发起邀请')
  const header = headers(auth,true)
  if (key) header['Idempotency-Key'] = key
  const result = await publicRequest<T>({
    url:'/api/v1/crew/'+endpoint+params, method:data?'POST':'GET', headers:header, data,
  })
  owner()
  return result
}
export function crewOptions(source:CrewSource) {
  return crew<Options>('options', queryString({...crewSource(source)}))
}
export function crewRows(filter:CrewQuery | null,page=1) {
  return crew<Crews>(filter?'one':'list', queryString({...filter,page,size:20}))
}
export function crewCommand<K extends 'create'|'change'>(endpoint:K) {
  const owner = captureOwner()
  let pending = ''
  let key = ''
  return async (data: K extends 'create'
    ? CrewSource & { requested:number; demand:DemandDraftInput }
    : { id:string; rev:number; action:CrewAction; reason?:string }) => {
    owner()
    const payload = JSON.stringify(data)
    if (payload !== pending) {
      key = createBookingUuid()
      pending = payload
    }
    const result = await crew<K extends 'create' ? {demandId:string} : Crews>(endpoint,'',{...data},key)
    pending = ''
    return result
  }
}
