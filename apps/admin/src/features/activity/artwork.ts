import { computed, shallowRef, watch } from 'vue'
import { drawAward, saveAward, type PrintSettings, type Certificate } from '../../../../shared/contest'
export function useArtwork(source:()=>PrintSettings|undefined,card:()=>Certificate|undefined){
  const bg=shallowRef<HTMLImageElement>(),error=shallowRef('')
  const path=computed(()=>source()?.background||'')
  watch(path,(url,_,cleanup)=>{
    bg.value=undefined;error.value=''
    if(!url)return
    const img=new Image()
    img.onload=()=>{bg.value=img}
    img.onerror=()=>{error.value='证书底图加载失败，请刷新重试'}
    cleanup(()=>{img.onload=img.onerror=null})
    img.src=url
  },{immediate:true})
  const art=computed(()=>{
    const s=source(),item=card()
    return s && item && (!s.background||bg.value?.getAttribute('src')===s.background) ? drawAward(s,item,bg.value):undefined
  })
  const image=computed(()=>art.value?.toDataURL('image/jpeg',.94)||'')
  function save(ext:'pdf'|'png'){
    const sheet=art.value, c=card(), t=source()
    if(sheet&&c&&t)saveAward(sheet,t,c,ext)
  }
  return {image,save,error}
}
