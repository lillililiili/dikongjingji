<script setup lang="ts">
import {ref,watch,onUnmounted} from 'vue'
import {onShow,onHide} from '@dcloudio/uni-app'
import {go,pilot,confirm,errorText,say,stamp,token,identityVersion} from './circle'
import {CREW_PREVIEW_ENABLED} from './application/circle-preview'
import {crewCommand,crewRows,type Crew,type CrewAction} from './crew'
const props=defineProps<{demandId?:string;orderId?:string;reservationId?:string;taskId?:string;list?:boolean;refresh?:number;active?:boolean}>()
const emit=defineEmits<{state:[rows:Crew[]|undefined]}>()
const rows=ref<Crew[]>([]),error=ref(''),loading=ref(false),busy=ref(false),historyId=ref('')
const hasMore=ref(false),visible=ref(true)
let seq=0,page=1
const change=crewCommand('change')
const filter=()=>props.list?null:{demandId:props.demandId,orderId:props.orderId,reservationId:props.reservationId,taskId:props.taskId}
async function refresh(quiet=false,append=false){
  if(!CREW_PREVIEW_ENABLED)return
  if(!token()){rows.value=[];error.value=props.list?'请登录后查看':'';return}
  const n=++seq
  const requested=append?page+1:1
  if(!quiet)loading.value=true
  try{
    const res=await crewRows(filter(),requested)
    if(n!==seq)return
    if(!Array.isArray(res.items))throw new Error('读取人员安排失败')
    const incoming=res.items
    rows.value=append?[...rows.value.filter(r=>!incoming.some(x=>x.id===r.id)),...incoming]:incoming
    page=requested
    hasMore.value=res.hasMore
    error.value=''
    emit('state',rows.value)
  }catch(e){
    if(n!==seq)return
    error.value=errorText(e)
    emit('state',undefined)
  }finally{if(n===seq)loading.value=false}
}
watch(()=>[props.demandId,props.orderId,props.reservationId,props.taskId,props.refresh],()=>{
  rows.value=[]
  if(CREW_PREVIEW_ENABLED)emit('state',undefined)
  void refresh()
},{immediate:true})
watch(identityVersion,()=>{
  ++seq
  rows.value=[]
  hasMore.value=false
  error.value='身份已切换，请返回后重新查看'
  emit('state',undefined)
})
onShow(()=>{visible.value=true})
onHide(()=>{visible.value=false})
const timer=CREW_PREVIEW_ENABLED?setInterval(()=>{
  // #ifdef H5
  if(document.hidden)return
  // #endif
  if(props.active!==false&&visible.value&&!busy.value&&!loading.value&&!error.value&&page===1&&(props.list||rows.value.length))void refresh(true)
},20000):undefined
onUnmounted(()=>{if(timer)clearInterval(timer);seq++})

async function update(row:Crew,action:CrewAction){
  if(busy.value||row.closed)return
  const accept=action==='accept', unavailable=action==='unavailable'
  if(unavailable ? !pilot||!row.canCoordinate : pilot||!row.canRespond||!row.candidate)return
  const title=unavailable?'请服务商协调档期？':accept?'同意更换主飞手？':'拒绝这次更换？'
  const msg=unavailable?'服务商将收到你的协调请求。作业不会回到任务大厅。':accept?'主飞手将由'+row.pilot.name+'改为'+row.candidate?.name+'，其他约定保持不变。':'保留原主飞手，请服务商重新协调档期或推荐其他人。'
  busy.value=true
  try{
    if(!await confirm(title,msg,unavailable?'申请协调':accept?'同意更换':'拒绝更换'))return
    await change({id:row.id,rev:row.rev,action,reason:unavailable?'飞手档期有变，申请服务商协调':undefined})
    say(unavailable?'已申请协调':accept?'主飞手已更换':'已通知服务商重新协调')
  }catch(e){say(errorText(e))}
  finally{await refresh(true);busy.value=false}
}
function detail(row:Crew){
  uni.navigateTo({url:row.orderId?'/pages/service-order/detail?orderId='+encodeURIComponent(row.orderId):'/pages/demand/quotes?demandId='+encodeURIComponent(row.demandId)})
}
</script>
<template>
 <view data-testid="crew-panel" v-if="CREW_PREVIEW_ENABLED && (list||rows.length||error)" :class="['crew-panel',{teal:pilot}]">
  <view v-if="error" class="empty" @click="refresh()">{{error}} · 重试</view>
  <view v-else-if="list&&!rows.length" class="empty">{{loading?'正在加载…':pilot?'暂无指定你担任主飞手的作业':'暂无作业邀请，可从飞行圈的飞手名片发起'}}</view>
  <view v-for="r in (error?[]:rows)" :key="r.id" :data-testid="'crew-row-'+r.id" class="plan">
   <view class="split"><text class="strong">{{list?r.name:'主飞手安排'}}</text><text :class="['badge',{muted:r.closed,alert:!r.closed&&r.status==='CHANGE'}]">{{r.label}}</text></view>
   <view v-if="r.taskLabel" class="sub">{{r.taskLabel}}</view>
   <view v-if="list" class="scope">{{r.city}} · {{r.scope}}</view>
   <view class="person" @click="r.pilot.userId&&go('profile',{userId:r.pilot.userId})">
    <view class="mark">{{r.pilot.name.slice(0,1)}}</view>
    <view class="who"><view class="strong">{{r.pilot.name}}<text v-if="r.pilot.userId"> ›</text></view><view class="sub">{{r.company}}</view></view>
   </view>
   <view v-if="r.count>1" class="extra">{{r.count}} 人作业 · 协作人员{{r.team?'　'+r.team:'待服务商安排'}}</view>
   <view v-if="r.status==='CHANGE'&&r.candidate&&!r.closed" class="swap">
    <view class="strong">建议更换为 {{r.candidate.name}}</view>
    <view v-if="r.candidate.skills?.length">{{r.candidate.skills.join(' · ')}}</view>
    <view v-if="r.candidate.userId" class="link" @click="go('profile',{userId:r.candidate.userId})">查看候选飞手名片 ›</view>
    <view class="why">更换原因　{{r.reason}}</view>
    <view v-if="!r.candidate.active" class="why">候选飞手当前不可用，请服务商重新协调。</view>
    <view v-if="r.canRespond&&!pilot" class="actions">
     <button data-testid="crew-reject" :disabled="busy" @click="update(r,'reject')">拒绝更换</button><button class="accept" data-testid="crew-accept" :disabled="busy||!r.candidate.active" @click="update(r,'accept')">同意更换</button>
    </view>
    <view v-else-if="pilot">等待客户回复，原安排暂未更换。</view>
   </view>
   <view v-else-if="!r.closed&&r.status==='WAIT'" class="sub">服务商确认主飞手档期后即可报价。</view>
   <view v-else-if="!r.closed&&r.status==='REVIEW'" class="sub">{{r.reason||'服务商正在重新协调档期'}}</view>
   <view v-if="r.history.length||list||taskId" class="split foot">
    <text v-if="r.history.length" @click="historyId=historyId===r.id?'':r.id">{{historyId===r.id?'收起记录':'安排记录'}} {{r.history.length}}</text>
    <text class="link" v-if="list&&!pilot" @click="detail(r)">{{r.orderId?'查看服务订单':'查看需求与报价'}} ›</text>
    <text class="link" data-testid="crew-unavailable" v-if="pilot&&r.status==='OK'&&r.canCoordinate&&!r.closed" @click="update(r,'unavailable')">档期有变，申请协调</text>
   </view>
   <view v-if="historyId===r.id"><view class="event" v-for="(e,i) in [...r.history].reverse()" :key="i">{{stamp(e.at)}}　{{e.text}}</view></view>
  </view>
  <button v-if="hasMore&&!error" class="link" :disabled="busy||loading" @click="refresh(false,true)">{{loading?'加载中…':'查看更多安排'}}</button>
 </view>
</template>
<style scoped>
.crew-panel{overflow-wrap:anywhere;--brand:#ba4200;--tint:#fff1e6;--solid:#ec5a00;font-size:14px;line-height:1.5;color:#192335;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-bottom:12px;width:100%;text-align:left}
.teal{--brand:#006e61;--tint:#e4f7f3;--solid:#007465}
.plan,.empty{background:white;border-radius:16px;padding:16px;box-shadow:0 3px 16px #1629410a;overflow-wrap:anywhere}
.empty{text-align:center;color:#586777;padding:24px 16px}.scope{margin-top:10px;font-size:14px;white-space:pre-line}
.split,.person,.actions{display:flex;align-items:center;justify-content:space-between;gap:9px}
.strong{font-size:16px;font-weight:700}.badge{color:var(--brand);font-size:12px;border-radius:7px;background:var(--tint);padding:4px 8px}.muted{color:#627086;background:#eff2f6}.alert{background:#fff0db;color:#a34900}
.person{justify-content:flex-start;margin:15px 0 10px}.mark{flex:0 0 38px;line-height:38px;text-align:center;border-radius:50%;color:var(--brand);background:var(--tint);font-weight:650;font-size:17px}
.who{min-width:0}.who .strong{font-size:15px}.sub,.event,.foot{color:#627086;font-size:13px}
.extra{padding:8px 0;font-size:13px}.swap{padding:13px;background:var(--tint);border-radius:12px;line-height:1.7;margin-top:10px}
.why,.event,.actions{margin-top:9px}.link{color:var(--brand);font-weight:600}.actions button{background:white;border-radius:24px;font-size:14px;line-height:39px;flex:1;padding:0 4px;color:var(--brand)}.actions button:after{border:0}.actions button.accept{color:#fff;background:var(--solid)}.actions button[disabled]{opacity:.5}
.foot{padding-top:12px;border-top:1px solid #eef1f6;margin-top:12px}
</style>
