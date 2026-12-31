<script setup lang="ts">
import {ref,computed} from 'vue'
import {onLoad,onShow,onHide,onUnload} from '@dcloudio/uni-app'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import {loadProfile,type Profile,back,kinds,person,region,type Kind} from './directory'
import {emblem} from './art'

const id=ref(''), target=ref(''), chosen=ref<Kind>()
onLoad(options=>{id.value=String(options?.id||'');target.value=String(options?.member||'')})
const society = ref<Profile>()
const pending = ref(true), failed = ref(false)
let turn = 0
async function read() {
  const current = ++turn
  failed.value = false
  pending.value = true
  try {
    const data = await loadProfile(id.value)
    if (turn === current) society.value = data
  } catch {
    if (turn === current) failed.value = true
  } finally {
    if (turn === current) pending.value = false
  }
}
function hide() {
  turn++
  society.value = undefined
  pending.value = true
}
onShow(read)
onHide(hide)
onUnload(hide)
const members=computed(()=>society.value?.members||[])
const available=computed(()=>kinds.filter(k=>members.value.some(m=>m.kind===k)))
const active=computed(()=>{
  if(chosen.value&&available.value.includes(chosen.value))return chosen.value
  return members.value.find(m=>m.id===target.value)?.kind||available.value[0]
})
const list=computed(()=>members.value.filter(e=>e.kind===active.value)
  .sort((a,b)=>Number(b.id===target.value)-Number(a.id===target.value)))
function select(k:Kind){
  chosen.value=k;target.value=''
}
</script>

<template>
 <view class="detail">
  <AppPageHeader title="学会详情" centered plain test-id="society" @back="back"/>
  <view v-if="pending" class="notice">正在加载学会资料…</view>
  <view v-else-if="failed" class="notice">学会资料加载失败<button @click="read">重新加载</button></view>
  <view v-else-if="!society" class="notice">该学会已暂停展示<button @click="back">返回学会名录</button></view>
  <template v-else>
   <view class="profile">
    <view class="head">
     <image :src="society.logo||emblem(society.name)" mode="aspectFit" class="logo"/>
     <view class="brief">
      <text class="name">{{society.name}}</text>
      <view class="location">
       <LineIcon name="pin" :size="15" color="#526684"/><text>{{region(society)}}</text>
      </view>
     </view>
    </view>
    <view class="about">
     <text class="body">{{society.intro}}</text>
     <view v-if="society.contact" class="office"><LineIcon d="M4 4h16v16H4zM2 8h4m-4 8h4m6-5a2 2 0 1 0 0-4 2 2 0 1 0 0 4m-3.5 5c0-4 7-4 7 0" :size="17" color="#556a87"/>
      <text class="key">对外联络</text><text class="value" selectable>{{society.contact}}</text>
     </view>
    </view>
   </view>
   <view v-if="available.length" class="roster">
    <view class="tabs" role="tablist" aria-label="公示分类">
     <button v-for="k in available" :key="k" role="tab" :aria-selected="k===active" :class="{active:k===active}" @click="select(k)">{{k}}</button>
    </view>
    <view class="people">
     <view v-for="(m,i) in list" :key="m.id" :class="['member',{match:m.id===target}]">
      <image v-if="m.logo||!person(m.kind)" :src="m.logo||emblem(m.name)" mode="aspectFit" :class="['portrait',{unit:!person(m.kind)}]"/>
      <view v-else class="initial" :class="'tone'+(i%4)" aria-hidden="true">{{m.name.slice(0,1)}}</view>
      <view class="brief">
       <view class="id"><text class="who">{{m.name}}</text><text v-if="m.role" :class="['role',{chair:m.role==='会长'}]">{{m.role}}</text></view>
       <text v-if="m.org||m.intro" class="subtitle">{{m.org||m.intro}}</text>
      </view>
     </view>
    </view>
   </view>
   <text v-else class="notice">暂无公示名单</text>
  </template>
 </view>
</template>

<style scoped>
.detail{background:#f4f7fb;min-height:100vh;padding-bottom:28px;color:#142137;box-sizing:border-box}
.profile{background:linear-gradient(145deg,#e2f0ff 3%,#f4f9ff 51%,#fff 78%);padding:23px 18px 0}
.head,.location,.office,.tabs,.member,.id{display:flex;align-items:center}
.head{gap:13px}
.logo{width:60px;height:60px;border-radius:50%;background:#fff;box-shadow:0 3px 12px #3256850e;flex:none}
.brief{min-width:0;flex:1;overflow-wrap:anywhere}
.name{display:block;font-size:clamp(17px,4.86vw,22px);font-weight:750;color:#102a4e;line-height:1.42}
.location{gap:4px;flex-wrap:wrap;color:#526684;font-size:13px;margin-top:7px}
.about{padding:15px 0}
.body{font-size:14px;line-height:1.8;display:block;white-space:pre-line;color:#43536b;overflow-wrap:anywhere}
.office{border-top:1px solid #e8eef5;gap:6px;padding-top:13px;margin-top:12px;align-items:flex-start;font-size:13px;line-height:1.5}
.office image{margin-top:1px}
.key{color:#566885;flex:none}
.value{flex:1;min-width:0;color:#223951;overflow-wrap:anywhere;margin-left:4px}
.roster{background:white;margin-top:9px}
.tabs{justify-content:space-around;border-bottom:1px solid #edf0f4;position:sticky;top:calc(60px + var(--status-bar-height,0px));z-index:4;background:white}
button{border:0;border-radius:0;line-height:1.45;padding:0;background:transparent;margin:0;font-family:inherit}
button::after{border:0}
.tabs button{display:flex;align-items:center;justify-content:center;position:relative;flex:1;height:50px;color:#4f6078;font-size:clamp(13px,3.7vw,16px)}
.tabs .active{color:#101d33;font-weight:700}
.tabs .active::before{position:absolute;content:'';width:26px;height:3px;border-radius:2px;bottom:0;left:calc(50% - 13px);background:#ff6900}
.people{padding:0 18px}
.member{gap:14px;padding:16px 0;border-bottom:1px solid #edf1f6}
.member:last-child{border-bottom:none}
.member.match{background:#fff8ee;margin:0 -18px;padding:16px 18px}
.portrait,.initial{flex:none;width:46px;height:46px;border-radius:50%}
.unit{border-radius:9px}
.initial{display:flex;align-items:center;justify-content:center;color:#3563a6;background:#e4efff;font-size:19px;font-weight:600}
.tone1{background:#dcf4f3;color:#136a6f}
.tone2{background:#ffeddc;color:#99491a}
.tone3{background:#eae9fc;color:#5553a0}
.id{gap:5px 9px;flex-wrap:wrap}
.who{font-size:16px;font-weight:650;line-height:1.45}
.role{color:#2b5e9d;background:#ecf4ff;border-radius:4px;font-size:12px;line-height:20px;padding:0 7px}
.role.chair{background:#fff2d9;color:#995800}
.subtitle{display:block;font-size:13px;line-height:1.55;color:#64748b;margin-top:4px;white-space:pre-line}
.notice{color:#717f95;text-align:center;display:block;font-size:14px;padding:68px 0}
.notice button{color:#c54600;margin:5px auto;font-size:14px;padding:10px}
</style>
