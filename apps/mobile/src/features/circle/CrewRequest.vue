<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useCurrentCityStore } from '../../shared/city/state/current-city'
import { DEMAND_DELIVERABLE_LABELS as labels, DEMAND_TYPE_INFO as types, type DemandDeliverableCode } from '../demand/domain/demand'
import { createDemandForm, DEMAND_ADDRESS_MAX, DEMAND_SCOPE_MAX, DEMAND_NOTE_MAX } from '../demand/application/demand-form'
import { back, errorText, identityVersion, say, shortCity, useCities } from './circle'
import { crewCommand, crewOptions, crewSource, toCrewDemand, type Job, type Options } from './crew'

const props = defineProps<{args:Record<string,string>;refresh:number;active:boolean}>()
const opts=ref<Options>(),error=ref(''),city=ref(''),scope=ref(''),address=ref(''),due=ref('')
const note=ref(''),budget=ref(''),count=ref(1),busy=ref(false),changed=ref(false)
// Public matches place the requested headcount in the first line of the demand note.
const publicNoteMax = DEMAND_NOTE_MAX - 12
const noteMax = computed(() => opts.value?.canInvite ? DEMAND_NOTE_MAX : publicNoteMax)
const jobs:Job[]=['AERIAL','SURVEY','INSPECTION']
const type=ref<Job>('AERIAL')
const ds=ref<DemandDeliverableCode[]>([])
const start=new Date(Date.now()+8*3600000).toISOString().slice(0,10)
const { cities, loadCities, problem } = useCities()
const currentCity = useCurrentCityStore()
const area=computed(()=>cities.value.find(c=>c.code===city.value))
const create = crewCommand('create')
let seq=0
function pick(j:Job){type.value=j;ds.value=[...types[j].defaultDeliverables]}
function toggle(x:DemandDeliverableCode){ds.value=ds.value.includes(x)?ds.value.filter(y=>y!==x):[...ds.value,x]}
function chooseCity(e:{detail:{value:number|string}}){city.value=cities.value[+e.detail.value]?.code||''}
function chooseDay(e:{detail:{value:string}}){due.value=e.detail.value}
watch(identityVersion,()=>{
  ++seq
  changed.value=true
  opts.value=undefined
  address.value=scope.value=note.value=budget.value=due.value=''
})
async function load(){
  const n=++seq
  error.value=''
  try {
    const source=crewSource(props.args)
    const [r]=await Promise.all([crewOptions(source),loadCities()])
    if(n!==seq)return
    if(problem.value)throw new Error(problem.value)
    if (!!source.userId !== !!r.canInvite) throw new Error('当前名片暂不支持邀请')
    const p=r.post
    const current=cities.value.find(c=>c.code===p?.cityCode) || cities.value.find(c=>c.code===currentCity.currentCity?.code)
    city.value=current?.code||''
    scope.value=(p?.title||'').slice(0,DEMAND_SCOPE_MAX)
    note.value=[p?.workTime,p?.budget,p?.body].filter(Boolean).join(' · ').slice(0,r.canInvite ? DEMAND_NOTE_MAX : publicNoteMax)
    pick(/巡检|巡查/.test(scope.value)?'INSPECTION':/测绘|建模/.test(scope.value)?'SURVEY':'AERIAL')
    opts.value=r
  } catch(e){if(n===seq)error.value=errorText(e)}
}
onMounted(load)
async function submit(){
  if(busy.value||changed.value||!opts.value||!props.active)return
  if(!area.value)return say('请选择作业城市')
  const cap=String(budget.value).trim()
  if(cap&&(!/^\d{1,9}(\.\d{1,2})?$/.test(cap)||+cap<=0||+cap>1e8))return say('请填写正确的预算金额')
  busy.value=true
  try {
    const demand = toCrewDemand({
      ...createDemandForm(type.value,area.value),
      address:address.value.trim(),scope:scope.value.trim(),dueDate:due.value||null,
      budgetMaxMinor:cap?Math.round(+cap*100):null,deliverables:ds.value,note:note.value.trim(),
    })
    const result=await create({...crewSource(props.args),requested:count.value,demand})
    uni.redirectTo({
      url:'/pages/demand/quotes?demandId='+encodeURIComponent(result.demandId),
      fail:()=>say('已提交，请在我的需求中查看'),
    })
  } catch(e){busy.value=false;say(errorText(e))}
}
</script>
<template>
 <view class="cr" data-testid="crew-request">
  <view class="nav"><text class="back" aria-label="返回" @click="back">‹</text>{{opts?.canInvite?'邀请作业':'提交作业需求'}}</view>
  <view v-if="changed" class="box">身份已切换，请返回后重新发起需求。</view>
  <view v-else-if="error" class="box" @click="load">{{error}} · 点此重试</view>
  <view v-else-if="!opts" class="box">正在核对作业信息…</view>
  <template v-else>
   <view v-if="opts.canInvite" class="box hero">
    <view class="caption">意向主飞手</view><view class="person">{{opts.name}}</view>
    <view class="company">{{opts.providerName}}</view>
    <view class="line">由所属服务商确认档期并报价。更换主飞手需经你同意。</view>
   </view>
   <view v-else class="box hero"><view class="person">从帖子发起需求</view>向符合条件的服务商征集报价，原帖仍可继续交流。</view>
   <view class="box">
    <view class="title">作业信息</view>
    <view class="chips"><text v-for="t in jobs" :key="t" :class="{active:t===type}" @click="pick(t)">{{types[t].label}}</text></view>
    <view class="row"><text>作业人数</text><view class="counter"><text role="button" aria-label="减少作业人数" @click="count=Math.max(1,count-1)">−</text>{{count}} 人<text role="button" aria-label="增加作业人数" @click="count=Math.min(20,count+1)">＋</text></view></view>
    <view v-if="!opts.canInvite" class="hint">作业人数将写入需求备注，由服务商安排团队。</view>
    <view class="hint" v-else-if="count>1">你指定 1 名主飞手，另 {{count-1}} 人由服务商安排。</view>
    <picker :range="cities" range-key="name" :value="Math.max(0,cities.findIndex(c=>c.code===city))" @change="chooseCity"><view class="row">作业城市<text>{{shortCity(area?.name)||'请选择'}}　›</text></view></picker>
    <input class="field" placeholder="请填写具体地点，如园区南门广场" v-model="address" :maxlength="DEMAND_ADDRESS_MAX" />
    <textarea class="desc" v-model="scope" placeholder="说明作业范围、点位和具体要求" :maxlength="DEMAND_SCOPE_MAX" />
    <picker mode="date" :start="start" :value="due||start" @change="chooseDay"><view class="row">期望完成日期<text>{{due||'可协商'}}　›</text></view></picker>
    <view class="row"><text>预算上限（元）</text><input type="digit" v-model="budget" maxlength="12" placeholder="选填" /></view>
   </view>
   <view class="box"><view class="title">交付成果<text>可多选</text></view>
    <view class="chips"><text v-for="d in types[type].deliverables" :class="{active:ds.includes(d)}" :key="d" @click="toggle(d)">{{labels[d]}}</text></view>
    <textarea class="desc small" :maxlength="noteMax" placeholder="其他要求（选填）" v-model="note"/>
   </view>
   <view class="footer"><button data-testid="crew-create" :disabled="busy" @click="submit">{{busy?'正在提交…':opts.canInvite?'提交邀请，等待确认':'提交需求，等待报价'}}</button></view>
  </template>
 </view>
</template>
<style scoped>
.cr{max-width:680px;margin:auto;overflow-wrap:anywhere;min-height:100vh;background:#f5f6f8;color:#172233;padding:0 14px 105px;box-sizing:border-box;font-size:15px}
.nav{padding-top:var(--status-bar-height,0px);background:white;position:sticky;top:0;margin:0 -14px;z-index:5;line-height:54px;text-align:center;font-size:18px;font-weight:700}
.back{position:absolute;left:0;width:48px;font-size:32px;font-weight:400}
.box{margin-top:12px;background:white;padding:17px;border-radius:17px;line-height:1.55}
.hero{background:linear-gradient(120deg,#ffead9,#fff8f0);color:#643113;font-size:13px}
.caption{color:#924200;font-weight:600;font-size:12px}
.person{font-size:22px;font-weight:750;color:#171e27;margin:2px 0}
.company{color:#394451;font-size:14px}
.line{margin-top:10px;border-top:1px solid #f3d8be;padding-top:10px}
.title{font-size:17px;font-weight:700;margin-bottom:12px}
.title text,.hint{font-size:12px;color:#6c7281;font-weight:400}.title text{margin-left:10px}
.chips,.counter,.row{display:flex;align-items:center;gap:8px}
.chips{flex-wrap:wrap}.chips text{font-size:14px;background:#f4f6f8;padding:7px 15px;border-radius:9px;border:1px solid transparent}
.chips text.active{background:#fff2e8;border-color:#ff873b;color:#b94200;font-weight:600}
.row{justify-content:space-between;min-height:50px;border-top:1px solid #f1f3f6}.chips+.row{margin-top:14px}
.counter text{width:32px;line-height:32px;text-align:center;background:#f5f6f8;border-radius:8px;font-size:18px}
.field,.desc{width:100%;background:#f6f7f9;border-radius:10px;box-sizing:border-box;padding:12px;font-size:14px;height:46px}
.desc{margin:10px 0;height:105px}.desc.small{height:76px;margin:14px 0 0}
.row input{max-width:45%;text-align:right}.footer{background:white;position:fixed;inset:auto 0 0;z-index:6;padding:12px 16px calc(12px + env(safe-area-inset-bottom));box-shadow:0 -4px 20px #1423350a}
.footer button{color:white;background:#f96505;border-radius:28px;font-size:16px;line-height:47px;font-weight:650}.footer button:after{border:0}
</style>
