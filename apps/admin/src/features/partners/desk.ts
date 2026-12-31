import { onMounted, onScopeDispose, ref, shallowRef } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { tokenStore } from '@/core/auth/token-store'

export const kinds=['品牌推广','渠道合作','培训机构合作']
export interface Resource {
  id:string; name:string; summary:string; cityCode:string; cityName?:string; kind:string; proof:string; expires:string|null
  updated:string; version:number; status:string
}
export interface Lead {
  id:string; kind:string; cityName:string; phone:string; contact:string; company:string; source:string
  intro?:string; status:string; version:number; updated:string
  history?:{version:number;updated:string;status:string;reply:string;note:string;actor:string}[]
}
export type Queue={items:Lead[];counts:Record<string,number>}
export type City={code:string;name:string;province:string;opened:boolean}
export const endpoint='/api/v1/ops/partners/'
export function resourcePayload(r:Resource,publish:boolean,confirmed:boolean){
  return { id:r.id||null,version:r.version,name:r.name.trim(),summary:r.summary.trim(),cityCode:r.cityCode,
    kind:r.kind,proof:r.proof.trim(),expires:r.expires||null,status:publish?'已上架':'草稿',confirmed:publish&&confirmed }
}
export function duplicate(r:Resource):Resource {
  return {id:'',name:r.name,summary:r.summary,cityCode:'',kind:r.kind,proof:'',expires:null,
    status:'草稿',version:0,updated:''}
}
export function useDesk<T>(fetch:()=>Promise<T>){
  const data=shallowRef<T>()
  const loading=ref(false)
  const saving=ref(false)
  const failure=ref('')
  let seq=0
  const session=tokenStore.generation
  const active=()=>session===tokenStore.generation
  async function read(){
    const current=++seq
    loading.value=true
    failure.value=''
    try{
      if(!active())throw new Error('登录状态已变化，请刷新页面')
      const result=await fetch()
      if(seq===current && active())data.value=result
    }catch(error){
      if(seq===current){data.value=undefined;failure.value=errorMessage(error)}
    }finally{if(seq===current)loading.value=false}
  }
  async function write(path:string,payload:object,message:string){
    if(saving.value||!active())return false
    saving.value=true
    try{
      await http.post(endpoint+path,payload)
      if(!active())return false
      ElMessage.success(message)
      await read()
      return true
    }catch(error){ElMessage.error(errorMessage(error));return false}
    finally{saving.value=false}
  }
  onMounted(read)
  onScopeDispose(()=>{++seq;data.value=undefined})
  return {data,loading,saving,failure,read,write,active}
}
export function confirmAction(question:string,title:string){
  return ElMessageBox.confirm(question,title,{type:'warning',confirmButtonText:'确认',cancelButtonText:'取消'})
    .then(()=>true,()=>false)
}
