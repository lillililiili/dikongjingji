import { ref } from 'vue'
import { CREW_PREVIEW_ENABLED } from './application/circle-preview'
import { toBeijingParts, padTwo } from '../../shared/time/beijing-time'
import { platformCityApi } from '../inspection/data/service-flow/uni-booking-http-client'
import { buildInspectionLoginUrl } from '../inspection/navigation/inspection-routes'
import { action, captureOwner, canWrite, chatEnabled, linkEnabled, identityVersion, pilot, queryString, token, type Args } from './circle-api'

export * from './circle-api'
export const ink = pilot ? '#006f68' : '#e45300'
type Destination = 'post' | 'profile' | 'edit' | 'inbox' | 'chat' | 'link' | 'request' | 'work'
let requested = false
export function takeCircleEntry() {
  const value = requested
  requested = false
  return value
}
export const say = (title:string) => uni.showToast({title,icon:'none',duration:2200})
export const errorText = (e:unknown) => e instanceof Error ? e.message : '网络异常，请稍后重试'
export const isAuth = (e:unknown) => (e as {status?:number})?.status === 401
export const shortCity = (name?:string) => name?.replace(/市$/,'') || ''
export function stamp(instant:string, dateOnly=false) {
 const d = new Date(instant)
 if (!instant || !Number.isFinite(+d)) return ''
 const {month,day,hour,minute}=toBeijingParts(d)
 return padTwo(month)+'-'+padTwo(day)+(dateOnly?'':' '+padTwo(hour)+':'+padTwo(minute))
}

export function path(page: Destination, args: Args = {}) {
  return '/pages/circle/' + page + queryString(args)
}
export function login(url: string) {
  if (pilot) uni.reLaunch({ url: '/pages/login' })
  else uni.navigateTo({ url: buildInspectionLoginUrl(url) })
}
export function go(page: Destination, args: Args = {}) {
  if ((page === 'request' || page === 'work') && !CREW_PREVIEW_ENABLED) return say('暂未开放作业邀请')
  if (page === 'request' && pilot) return say('请在客户版提交作业需求')
  if (page === 'link' && !linkEnabled) return say('暂未开放身份关联')
  if (page === 'chat' && !chatEnabled) return say('暂未开放私信')
  if (page === 'edit' && !canWrite) return say('暂未开放发帖')
  const url = path(page, args)
  if (!token() && (page === 'work' || page === 'request' || page === 'link' || page === 'edit' || page === 'inbox' || page === 'chat' || (page === 'profile' && !args.userId))) return login(url)
  uni.navigateTo({ url })
}
export function back() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else {
    requested = !pilot
    uni.switchTab({ url: pilot ? '/pages/circle/index' : '/pages/discover/index' })
  }
}
export function confirm(title:string, content:string, confirmText='确定') {
 const version=identityVersion.value
 return new Promise<boolean>(resolve=>uni.showModal({title,content,confirmText,confirmColor:ink,success:r=>resolve(r.confirm && version === identityVersion.value),fail:()=>resolve(false)}))
}
const reasons=['虚假或欺诈信息','骚扰或辱骂','广告或引流','侵犯隐私或权益','危险违规行为','其他违规内容']
export function report(target:Args) {
 if(!token()) return login(target.id ? path('post',{id:target.id}) : path('profile',{userId:target.userId}))
 const version=identityVersion.value
 const owner=captureOwner()
 uni.showActionSheet({itemList:reasons,async success({tapIndex}){
  if(version!==identityVersion.value)return
  const reason=reasons[tapIndex]
  if(!await confirm('确认举报？','举报原因为“'+reason+'”，提交后由平台核查。','提交'))return
  try{ owner(); await action('REPORT',{...target,reason}); say('已提交举报，等待平台核查') }catch(e){say(errorText(e))}
 }})
}
export function useCities() {
 const cities=ref<Array<{code:string;name:string}>>([])
 const problem=ref('')
 async function loadCities() {
  problem.value=''
  try{
   const d=await platformCityApi.load()
   cities.value=(d.openCities||[]).map(city=>({code:city.code,name:shortCity(city.name)}))
   if(!cities.value.length) problem.value='暂无开通城市'
  }catch{problem.value='城市列表加载失败'}
 }
 return {cities,problem,loadCities}
}
