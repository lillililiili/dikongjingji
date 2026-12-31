import { openAwardFile } from './native-award'
import type { RenderInput, RenderOutput } from './award-renderer'
import { computed, shallowRef, watch } from 'vue'
import { drawAward, saveAward, type PrintSettings, type Certificate } from '../../../../shared/contest'
export function useArtwork(source:()=>PrintSettings|undefined,card:()=>Certificate|undefined){
  const bg=shallowRef<HTMLImageElement>(),error=shallowRef('')
  const frame=shallowRef<RenderInput|null>(null),nativeImage=shallowRef('')
  let seq=0
  function render(format:RenderInput['format']) {
    const settings=source(),current=card()
    frame.value = settings && current ? {seq:++seq,settings,card:current,format} : null
  }
  function receive(result:RenderOutput) {
    if (result.seq!==frame.value?.seq)return
    if(!result.data){error.value='证书生成失败，请重试';return}
    error.value=''
    if(result.format==='preview')nativeImage.value=result.data
    else openAwardFile(result)
  }
  // #ifdef APP-PLUS
  watch([source,card],()=>{
    nativeImage.value=''
    render('preview')
  },{immediate:true,deep:true})
  // #endif
  const path=computed(()=>source()?.background||'')
  watch(path,(url,_,cleanup)=>{
    bg.value=undefined;error.value=''
    if(!url)return
    if(typeof Image==='undefined')return
    const img=new Image()
    img.crossOrigin='anonymous'
    img.onload=()=>{bg.value=img}
    img.onerror=()=>{error.value='证书底图加载失败，请刷新重试'}
    cleanup(()=>{img.onload=img.onerror=null})
    img.src=url
  },{immediate:true})
  const art=computed(()=>{
    const s=source(),item=card()
    return typeof document!=='undefined' && s && item && (!s.background||bg.value?.getAttribute('src')===s.background) ? drawAward(s,item,bg.value):undefined
  })
  const image=computed(()=>nativeImage.value||art.value?.toDataURL('image/jpeg',.94)||'')
  function save(ext:'pdf'|'png'){
    if(typeof document==='undefined'){render(ext);return}
    const sheet=art.value, c=card(), t=source()
    if(sheet&&c&&t)saveAward(sheet,t,c,ext)
  }
  return {image,save,error,frame,receive}
}
