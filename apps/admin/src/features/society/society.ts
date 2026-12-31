import { displayMediaUrl } from '@/core/ui/media-url'

export const kinds = ['学会领导','理事单位','会员单位','个人会员'] as const
export type Kind = typeof kinds[number]
export const person = (kind:Kind)=>kind==='学会领导'||kind==='个人会员'
export interface Entry {
  id:string
  kind:Kind
  role:string
  name:string
  org:string
  intro:string
  logo:string
}
export interface Profile {
  id:string
  name:string
  province:string
  cityCode:string
  city:string
  intro:string
  contact:string
  logo:string
  members:Entry[]
}
export interface ManagedEntry extends Entry {visible:boolean;consent:boolean}
export interface ManagedSociety extends Profile {
  members:ManagedEntry[]
  version:number
  published:boolean
}
export interface Register {
  total:number
  items:ManagedSociety[]
  cities:{name:string;province:string;code:string}[]
}

export const region=(s:Profile)=>s.city && s.city!==s.province ? s.province+' · '+s.city : s.province
export const within=(s:string,term:string)=>s.toLowerCase().includes(term.toLowerCase().trim())
export const matches=(m:Entry,term:string)=>[m.name,m.role,m.org,m.kind].some(t=>within(t,term))
export const publicCount=(s:Pick<ManagedSociety, 'members'>)=>s.members.filter(m=>m.visible&&(!person(m.kind)||m.consent)).length

export const codes: Record<Kind, string> = {学会领导:'LEADER',理事单位:'COUNCIL',会员单位:'UNIT',个人会员:'PERSON'}
export const labels: Record<string, Kind> = Object.fromEntries(kinds.map(k => [codes[k], k]))
export function preview(url:string) {
  return import.meta.env.DEV ? url.replace(/^https:\/\/media\.dev\.localhost\/ops-media\//,'/api/v1/dev/ops-media/') : displayMediaUrl(url)
}
