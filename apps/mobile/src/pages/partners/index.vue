<script setup lang="ts">
import { computed, reactive, ref, onUnmounted } from 'vue'
import { onLoad, onShow, onBackPress } from '@dcloudio/uni-app'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { formatBeijingTime, toBeijingDate } from '@/shared/time/beijing-time'
import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { createBookingUuid } from '@/features/inspection/application/service-flow/booking-crypto'
import { onBookingSessionChanged, sameBookingRequestOwner } from '@/features/inspection/application/service-flow/booking-auth-context'
import { PARTNERS_PREVIEW_ENABLED } from '@/features/partners/application/partners-preview'
import {
  home, mine, applyFor, supplement, token, validForm, partnerRoute, signupUrl,
  type City, type Resource, type RecordItem,
} from '@/features/partners/partner-api'
import LineIcon from '@/shared/ui/LineIcon.vue'

const store = useCurrentCityStore()
const titles = { index:'合作中心', city:'城市合伙人', business:'商务合作', join:'机构入驻', mine:'我的申请', form:'提交合作申请' }
type Mode = keyof typeof titles
const mode = ref<Mode>('index')
const kinds = ['品牌推广','渠道合作','培训机构合作']
const blank = () => ({cityCode:'',kind:'',contact:'',phone:'',company:'',intro:'',consent:false})
const form = reactive(blank())
const list = ref<RecordItem[]>([])
const directory = ref<City[]>([])
const partners = ref<Resource[]>([])
const selected = ref<Resource>()
const chosen = computed(()=>directory.value.find(c=>c.code===form.cityCode))
const search = ref('')
const visible = computed(()=>directory.value.filter(c=>(c.province+c.name).includes(search.value.trim())))
const picking = ref(false)
const pending = ref(false)
const loading = ref(false)
const error = ref('')
const issue = ref('')
const extra = ref<Record<string,string>>({})
const more = ref(false)
let owner = token(), command = '', seq = 0, page = 0, focus = ''
const time = (value:string) => toBeijingDate(new Date(value)) + ' ' + formatBeijingTime(value)
const say = (title:string) => uni.showToast({icon:'none',title})
const login = (tab:Mode) => uni.navigateTo({url:buildInspectionLoginUrl(partnerRoute+'?tab='+tab)})
function reset() {
  ++seq
  owner = token()
  list.value = []
  extra.value = {}
  selected.value = undefined
  command = focus = issue.value = error.value = ''
  picking.value = pending.value = more.value = loading.value = false
  Object.assign(form,blank())
  mode.value = 'index'
}
onUnmounted(onBookingSessionChanged((before,after)=>{
  if(before!==after && !sameBookingRequestOwner(before,after)) reset()
}))
onUnmounted(()=>{++seq})

async function load(append=false) {
  if(!PARTNERS_PREVIEW_ENABLED) return
  if(owner!==token() && !sameBookingRequestOwner(owner,token())) reset()
  if(mode.value==='mine'&&!owner) return login('mine')
  const current=++seq
  loading.value=true
  error.value=''
  try {
    if(mode.value==='mine') {
      const next = append ? page+1 : 1
      const result=await mine(owner,next,focus)
      if(current!==seq) return
      const seen = new Set(append ? list.value.map(r=>r.id) : [])
      list.value=[...(append?list.value:[]),...result.items.filter(r=>!seen.has(r.id))]
      more.value = result.hasMore
      page=next
    } else {
      const city=store.currentCity?.code||''
      const result=await home(city)
      if(current!==seq) return
      partners.value=result.resources
      directory.value=result.cities
      if(selected.value && !result.resources.some(r=>r.id===selected.value?.id && r.version===selected.value.version)) {
        error.value='资源已更新，请返回合作中心重新选择'
      }
    }
  } catch(e) {
    if(current!==seq)return
    if(mode.value==='mine')list.value=[]
    else partners.value=[]
    error.value=(e as Error).message
  } finally {if(current===seq)loading.value=false}
}
function go(to:Mode) {
  if(to==='mine'&&!token())return login('mine')
  mode.value=to
  if(to!=='form')selected.value=undefined
  if(to==='mine'||to==='index')void load()
  issue.value=''
  uni.pageScrollTo({scrollTop:0,duration:0})
}
function apply(kind:string,resource?:Resource) {
  if(!token())return login(kind==='城市合伙人'?'city':'business')
  selected.value=resource
  command=createBookingUuid()
  const cityCode=resource && resource.cityCode!=='ALL'?resource.cityCode:store.currentCity?.code||''
  Object.assign(form,blank(),{kind,cityCode})
  go('form')
}
function back() {
  if(pending.value)return
  if(picking.value){picking.value=false;return}
  if(mode.value==='form')return go(selected.value?'index':form.kind==='城市合伙人'?'city':'business')
  if(mode.value!=='index')return go('index')
  if(getCurrentPages().length>1)uni.navigateBack()
  else uni.switchTab({url:'/pages/mine/index'})
}
async function submit(item?:RecordItem) {
  if(pending.value||loading.value)return
  issue.value=item ? (extra.value[item.id]?.trim()?'':'请填写补充内容') : validForm({...form,cityCode:chosen.value?.code||''})
  if(issue.value)return say(issue.value)
  const current=++seq
  pending.value=true
  try {
    if(item)await supplement(owner,item,extra.value[item.id])
    else await applyFor(owner,form,command,selected.value)
    if(current!==seq)return
    if(item)delete extra.value[item.id]
    else Object.assign(form,blank())
    focus=item?.id||''
    go('mine')
    say(item?'已补充资料':'已提交申请')
  }catch(e){
    if(current===seq){issue.value=(e as Error).message;say(issue.value)}
  }finally{pending.value=false}
}
function signup() {
  const url=signupUrl()
  if(!url)return
  // #ifdef H5
  window.open(url,'_blank','noopener,noreferrer')
  // #endif
  // #ifdef APP-PLUS
  plus.runtime.openURL(url,()=>say('打开工作台失败，请稍后重试'))
  // #endif
}
onLoad(q=>{
  if(q?.tab&&['city','business','join','mine'].includes(q.tab))mode.value=q.tab as Mode
  if(q?.focus&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(q.focus))focus=q.focus
})
onShow(()=>{void load()})
onBackPress(e=>{if(e.from==='navigateBack'||(mode.value==='index'&&!picking.value))return false;back();return true})
</script>

<template>
 <view v-if="!PARTNERS_PREVIEW_ENABLED" class="coop notice">合作中心暂未开放</view>
 <view v-else class="coop">
  <view class="top">
   <button aria-label="返回" @click="back"><LineIcon d="M15 5l-7 7 7 7" :size="21"/></button>
   <text>{{titles[mode]}}</text>
   <button v-if="mode==='index'" class="link" @click="go('mine')">我的申请</button>
   <button v-else-if="mode==='mine'" class="link" @click="load()">刷新</button>
   <view v-else/>
  </view>
  <view class="body">
   <text v-if="loading&&mode==='index'" class="note">正在加载合作资源…</text>
   <button v-if="error" class="notice" @click="load()">{{error}}，点此重试</button>
   <template v-if="mode==='index'">
    <button class="hero" @click="go('city')">
     <view class="mark"><LineIcon :size="125" :stroke-width=".55" color="#ffa273" d="M2 21h20M4 21V10l5-3v14m2-1V6l4-3v18m2 0v-9l4 2v7M1 14L20 5m0 0l-2 4m2-4l-4-1"/></view>
     <text class="kicker">城市招募</text><text class="big">城市合伙人</text>
     <text>与本地团队一起拓展低空服务</text>
     <view class="cta">了解并申请 <LineIcon name="forward" :size="13" color="#fff"/></view>
    </button>
    <view class="section">
     <button class="row" @click="go('join')">
      <view class="icon"><LineIcon color="#ed6000" d="M4 10v10h16V10M2 9l3-5h14l3 5a3.3 3.3 0 0 1-5 2 4 4 0 0 1-5 0 4 4 0 0 1-5 0 3.3 3.3 0 0 1-5-2zM10 20v-5h4v5"/></view>
      <view class="copy"><text class="title">机构入驻</text><text>开店卖设备或提供专业服务</text></view><LineIcon name="forward" :size="16"/>
     </button>
     <button class="row" @click="go('business')">
      <view class="icon"><LineIcon color="#ed6000" d="M3 7h18v13H3zM8 7V4h8v3M3 12l9 2 9-2M12 12v4"/></view>
      <view class="copy"><text class="title">商务合作</text><text>品牌推广、渠道与培训合作</text></view><LineIcon name="forward" :size="16"/>
     </button>
    </view>
    <view v-if="partners.length" class="section">
     <text class="title">合作资源</text>
     <button v-for="p in partners" :key="p.id" class="row" @click="apply(p.kind,p)">
      <view class="copy"><text class="title">{{p.name}}</text><text>{{p.summary}}</text><text class="accent">提交{{p.kind}}意向</text></view><LineIcon name="forward" :size="16"/>
     </button>
    </view>
    <text class="note">城市合伙人及商务合作的进度可在「我的申请」查看。机构入驻由工作台单独审核。</text>
   </template>
   <template v-else-if="mode==='city'">
    <view class="section">
     <text class="title">在你的城市开展低空服务</text>
     <text>我们寻找熟悉本地行业的团队和个人，共同对接无人机作业需求、培训机构和设备资源。</text>
     <text class="title">合作权益</text>
     <text>双方确认合作后，可按约定参与本地项目对接、联合活动及城市推广。具体权益以双方协议为准。</text>
     <text class="title">申请条件</text>
     <text>熟悉当地市场，有行业或团队资源，能持续对接需求、跟进服务并维护合作关系。</text>
    </view>
    <text class="note">尚未开通服务的城市也能提交意向。提交申请不会自动开通城市、授予独家代理权或接单权限。</text>
    <button class="primary" @click="apply('城市合伙人')">申请城市合伙人</button>
   </template>
   <template v-else-if="mode==='business'">
    <view class="section">
     <text class="title">选择合作方向</text>
     <button v-for="(k,i) in kinds" :key="k" class="row" @click="apply(k)">
      <view class="copy"><text class="title">{{k}}</text><text>{{['新品发布、设备展示及联合推广','项目资源对接、渠道互荐及市场拓展','飞行实训、课程共建及招生合作'][i]}}</text></view>
      <LineIcon name="forward" :size="16"/>
     </button>
    </view>
   </template>
   <template v-else-if="mode==='join'">
    <view class="section">
     <text class="title">商家</text><text>销售或出租设备、配件，提供线上课程。</text>
     <text class="title">服务商</text><text>承接巡检、航拍、测绘及设备维护等服务。</text>
     <text class="title">如何申请</text><text>同一家机构可同时申请多种身份。请在工作台注册机构账号、提交资质，平台审核后开通相应业务。</text>
    </view>
    <text class="note">将打开人人低空工作台。已入驻机构可直接登录，查看资质和身份进度。</text>
    <button v-if="signupUrl()" class="primary" @click="signup">前往工作台申请入驻</button>
    <text v-else class="notice">请在电脑版运营工作台登录页选择「申请入驻」。</text>
   </template>
   <template v-else-if="mode==='form'">
    <view class="section">
     <text class="title">{{form.kind}}{{selected?' · '+selected.name:''}}</text>
     <button class="row" :disabled="!!selected&&selected.cityCode!=='ALL'" @click="search='';picking=true">
      <text class="copy">意向城市</text><text>{{chosen?.name||'请选择'}}</text><LineIcon v-if="!selected||selected.cityCode==='ALL'" name="forward" :size="15"/>
     </button>
     <text v-if="chosen&&!chosen.opened" class="note">该城市尚未开通本地服务，可以先提交意向。</text>
     <input v-model="form.contact" aria-label="联系人" placeholder="联系人" :maxlength="30"/>
     <input v-model="form.phone" aria-label="联系手机号" placeholder="联系手机号" type="number" :maxlength="11"/>
     <input v-model="form.company" aria-label="机构或团队名称" placeholder="机构或团队名称（选填）" :maxlength="80"/>
     <textarea v-model="form.intro" aria-label="合作计划" :maxlength="500" placeholder="合作计划，请介绍资源和需求，勿填敏感证件"/>
    </view>
    <text class="note">联系资料仅供平台授权运营人员跟进，平台不会自动转交合作方。</text>
    <button class="agree" role="checkbox" :aria-checked="form.consent" @click="form.consent=!form.consent"><view :class="{checked:form.consent}"><LineIcon v-if="form.consent" name="check" color="#fff" :size="14"/></view>同意平台就本次申请联系我</button>
    <text v-if="issue" class="accent">{{issue}}</text>
    <button class="primary" :disabled="pending||loading||!!error" @click="submit()">提交申请</button>
   </template>
   <template v-else>
    <view v-if="!list.length&&!error" class="section">
     <text class="title">{{loading?'正在加载…':'暂无合作申请'}}</text>
     <text>城市合伙人和商务合作的申请会出现在这里。</text>
     <button class="primary" v-if="!loading" @click="go('index')">浏览合作方式</button>
    </view>
    <view v-for="item in list" :key="item.id" class="section">
     <view class="line"><text class="title">{{item.kind}}</text><text class="accent">{{item.status}}</text></view>
     <text>{{item.cityName}} · {{item.contact}} {{item.phone}}</text>
     <text v-if="item.company">{{item.company}}</text><text v-if="item.source">{{item.source}}</text><text>{{item.intro}}</text>
     <view v-for="step in item.history" :key="step.version" class="step"><text class="small">{{time(step.updated)}}　{{step.status}}</text><text>{{step.reply}}</text></view>
     <template v-if="item.status==='待补充'">
      <textarea v-model="extra[item.id]" :maxlength="500" placeholder="根据反馈补充资料，请勿填写敏感证件信息"/>
      <button class="primary" :disabled="pending" @click="submit(item)">提交补充资料</button>
     </template>
     <text v-if="item.status==='初审通过'" class="note">合作安排以双方后续签约为准。初审通过不会开通机构或经营权限。</text>
    </view>
    <button v-if="more" class="notice" :disabled="loading" @click="load(true)">{{loading?'加载中…':'查看更多申请'}}</button>
   </template>
  </view>
  <view v-if="picking" class="mask" @click.self="picking=false">
   <view class="sheet">
    <view class="line"><text class="title">选择意向城市</text><button @click="picking=false">取消</button></view>
    <input v-model="search" placeholder="搜索省份或城市"/>
    <scroll-view scroll-y style="height:50vh">
     <button v-for="c in visible" :key="c.code" class="line area" @click="form.cityCode=c.code;picking=false"><text>{{c.name}}</text><text class="small">{{c.province}}</text></button>
     <text v-if="!visible.length">暂无匹配城市</text>
    </scroll-view>
   </view>
  </view>
 </view>
</template>

<style scoped>
.coop{background:#f5f6f8;color:#1c2027;min-height:100vh;font-size:14px;line-height:1.65}
.coop button{border:0;background:none;margin:0;padding:0;color:inherit;line-height:inherit;font-size:inherit;text-align:left;border-radius:0}
.coop button::after{border:0}
.coop button:active{opacity:.75}
.top,.line,.row,.agree,.cta{display:flex;align-items:center}
.top,.line{justify-content:space-between}
.top{position:sticky;top:0;z-index:2;display:grid;grid-template-columns:1fr auto 1fr;padding:var(--status-bar-height,env(safe-area-inset-top)) 16px 0;background:#fff;font-size:17px;font-weight:650}
.top button{min-height:50px;display:flex;align-items:center}
.top .link{justify-self:end;color:#ab4700;font-size:14px;font-weight:500}
.body{padding:16px 16px calc(env(safe-area-inset-bottom) + 32px);display:grid;gap:15px;grid-template-columns:minmax(0,1fr)}
.coop .hero{overflow:hidden;border-radius:18px;background:linear-gradient(120deg,#26292e,#46332c 80%,#68422a);color:white;display:grid;padding:22px;gap:6px;position:relative}
.hero text,.cta{position:relative}
.mark{position:absolute;right:-5px;bottom:0;opacity:.44;transform:rotate(-8deg)}
.kicker,.small,.note,.agree{font-size:13px}
.kicker{color:#ffc395}.big{font-size:26px;line-height:1.3;font-weight:750}
.cta{width:max-content;background:#e75a00;padding:7px 15px;gap:7px;border-radius:18px;margin-top:12px;font-weight:600}
.section,.sheet{padding:18px;border-radius:16px;background:white;color:#535b68;overflow-wrap:anywhere}
.section,.step,.copy,.sheet{display:flex;flex-direction:column;gap:9px}
.title{font-size:17px;font-weight:650;color:#1c2027}
.section>text.title:not(:first-child){margin-top:10px}
.section .row{width:100%;gap:11px;min-height:44px;white-space:normal;padding:4px 0}
.row+.row,.area+.area{border-top:1px solid #f0f1f3}
.section .row+.row{padding-top:14px}
.copy{flex:1;gap:2px;font-size:13px}
.icon{background:#fff2e8;width:42px;height:42px;border-radius:14px;display:grid;place-items:center}
.note,.small,.coop .agree{color:#697180}
.accent,.coop .notice{color:#bb4900}
.coop .primary{display:flex;align-items:center;justify-content:center;width:100%;font-weight:650;font-size:16px;background:#fa6700;color:white;min-height:46px;border-radius:25px;text-align:center}
.coop .primary[disabled]{opacity:.6}
.coop input,.coop textarea{background:#f6f7f9;font-size:14px;box-sizing:border-box;padding:12px;border-radius:10px;width:100%;height:46px}
.coop textarea{height:108px}
.step{border-left:2px solid #e3e5e8;padding-left:12px;gap:3px;margin-top:6px}
.step:first-of-type{border-left-color:#f60}
.agree{gap:8px;min-height:36px}
.agree>view{width:17px;height:17px;border:1px solid #b8bdc5;border-radius:5px;display:grid;place-items:center}
.agree .checked{background:#e75a00;border-color:#e75a00}
.mask{position:fixed;inset:0;background:#15171870;z-index:10;display:flex;align-items:flex-end}
.sheet{box-sizing:border-box;width:100%;padding-bottom:calc(env(safe-area-inset-bottom) + 18px);border-radius:20px 20px 0 0}
.sheet .area{min-height:46px;width:100%}
</style>
