<script setup lang="ts">
import {ref,onUnmounted,watch} from 'vue'
import {go,token,identityVersion} from './circle'
import {crewRows} from './crew'
const count=ref(0)
let seq=0
async function refresh(){
  const n=++seq
  if(!token()){count.value=0;return}
  try{
    const res=await crewRows(null)
    if(n===seq)count.value=res.pendingCount||0
  }catch{if(n===seq)count.value=0}
}
watch(identityVersion,()=>{count.value=0;void refresh()},{immediate:true})
const timer=setInterval(()=>{
  // #ifdef H5
  if(document.hidden)return
  // #endif
  void refresh()
},30000)
onUnmounted(()=>{++seq;clearInterval(timer)})
</script>
<template><view v-if="count" class="proposal" @click="go('work')"><text>有 {{count}} 项主飞手变更待你确认</text><text>去查看 ›</text></view></template>
<style scoped>.proposal{display:flex;justify-content:space-between;margin:10px 14px;padding:12px 14px;border-radius:12px;background:#fff2e5;color:#a54000;font-weight:600;font-size:13px}</style>
