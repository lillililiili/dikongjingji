<script setup lang="ts">
import {ref, watch, computed} from 'vue'
import {api,errorText,go,pilot,personal,identityVersion,say,token,useCities,canWrite,ink,login,path,type Feed} from './circle'
import LineIcon from '../../shared/ui/LineIcon.vue'
import CrewNotice from './CrewNotice.vue'
import { CREW_PREVIEW_ENABLED, CIRCLE_PREVIEW_ENABLED } from './application/circle-preview'
import CircleCard from './CircleCard.vue'
import './circle.css'
import CircleIdentityCheck from './CircleIdentityCheck.vue'
import { identityBlocked, useIdentityGuard } from './circle-identity'
const props=defineProps<{active:boolean;cityCode?:string;cityName?:string}>()
const visible=useIdentityGuard(()=>props.active && CIRCLE_PREVIEW_ENABLED)
const {cities,loadCities,problem}=useCities()
const scope=ref<'ALL'|'CITY'>('ALL'),sort=ref('LATEST'),category=ref('ALL')
const filter=ref(''),keyword=ref(''),searching=ref(false)
const data=ref<Feed>(),error=ref(''),loading=ref(false)
const city=ref(props.cityCode||'')
const more=ref(false),moreError=ref(false)
let page=0
const area=computed(()=>cities.value.find(c=>c.code===city.value)?.name||props.cityName||'选择城市')
const options=[['LATEST','最新'],['HOT','热门'],['FOLLOWING','关注']]
const available=computed(()=>data.value?.categories?.filter(c=>c.enabled!==false)||[])
function create() {
 if(!visible.value)return
 if(!canWrite || (token() && data.value && !data.value.canPost)) return say(data.value?.me?.banned?'当前身份已被禁言':'暂未开放发帖')
 go('edit',{cityCode:scope.value==='ALL'?'ALL':city.value, category:category.value==='ALL'?'SHARE':category.value})
}
const session=ref('')
let seq=0
function badge(count:number) {
 if(!pilot || !props.active)return
 if(count>0)uni.setTabBarBadge({index:2,text:count>99?'99+':String(count)})
 else uni.removeTabBarBadge({index:2})
}
watch(identityVersion,()=>{
 ++seq
 data.value=undefined
 const loginChanged=session.value!==(token()||'')
 session.value=''
 filter.value=keyword.value=''
 sort.value='LATEST'
 badge(0)
 if(loginChanged && visible.value)void refresh()
},{flush:'sync'})
async function refresh(append=false) {
 if(!visible.value) return
 if(!data.value)badge(0)
 if(append && (loading.value || more.value || !data.value?.hasMore)) return
 const key=++seq
 if(session.value!==(token()||'')){
  data.value=undefined
  session.value=token()||''
  append=false
  if(!session.value)sort.value='LATEST'
 }
 error.value=''
 loading.value=!append
 more.value=append
 moreError.value=false
 const requested=append?page+1:1
 try {
  const response=await api('feed',{
   category:category.value, cityCode:scope.value==='CITY'?city.value:'ALL',
   sort:sort.value, keyword:keyword.value,
  }, requested)
  if(key!==seq)return
  if(!Array.isArray(response.items) || !Array.isArray(response.categories))throw new Error('获取飞行圈失败，请重新加载')
  if(append && data.value) {
   const seen=new Set(data.value.items.map(item=>item.id))
   response.items=[...data.value.items,...response.items.filter(item=>!seen.has(item.id))]
  }
  data.value=response
  badge(response.unread)
  page=requested
  if(!city.value && response.me?.cityCode && response.me.cityCode!=='ALL')city.value=response.me.cityCode
 }catch(e){
  if(key!==seq)return
  if(append)moreError.value=true
  else error.value=errorText(e)
 }finally{if(key===seq){loading.value=false;more.value=false}}
}
const loadMore=()=>refresh(true)
watch(()=>props.cityCode,v=>{city.value=v||'';if(scope.value==='CITY')void refresh()})
watch(visible,on=>{if(on)void refresh();else ++seq},{immediate:true})
if(pilot && CIRCLE_PREVIEW_ENABLED)void loadCities()
function chooseSort(value:string){
 if(value==='FOLLOWING'&&!token())return login(path('profile'))
 sort.value=value
 apply()
}
function apply(){void refresh();uni.pageScrollTo({scrollTop:0,duration:0})}
function search(){
 searching.value=!searching.value
 if(!searching.value){filter.value='';keyword.value='';apply()}
 else uni.pageScrollTo({scrollTop:0,duration:0})
}
function selectCity(index:number){city.value=cities.value[index]?.code;scope.value='CITY';apply()}
function local(){
 if(!city.value)return say('请先选择城市')
 scope.value='CITY';apply()
}
defineExpose({refresh,search,create,loadMore})
</script>
<template>
 <CircleIdentityCheck v-if="identityBlocked" />
 <view v-if="!CIRCLE_PREVIEW_ENABLED" class="fc-empty">飞行圈尚未开通</view>
 <view v-else v-show="!identityBlocked" class="fc" :class="{'fc-pilot':pilot}" data-testid="circle-feed">
  <view v-if="pilot" class="fc-bar fc-titlebar">
   <text class="fc-flex">飞行圈</text>
   <button v-if="personal" class="fc-sm fc-current" @click="go('link')">个人身份</button>
   <button aria-label="搜索飞行圈" @click="search"><LineIcon name="search" color="#fff" :size="21"/></button>
   <button v-if="canWrite && (!token() || data?.canPost)" class="fc-post" aria-label="发布飞行圈帖子" @click="create"><LineIcon name="plus" :size="17" color="#006f68"/>发帖</button>
  </view>
  <CrewNotice v-if="visible && CREW_PREVIEW_ENABLED && !pilot" />
  <view v-if="searching" class="fc-row fc-topics">
   <input v-model="filter" class="fc-input fc-flex" focus placeholder="搜标题、内容或设备" :maxlength="50" confirm-type="search" @confirm="keyword=filter.trim();apply()"/>
   <button class="fc-link" @click="keyword=filter.trim();apply()">搜索</button><button @click="search">取消</button>
  </view>
  <view class="fc-line fc-tools">
   <view class="fc-row">
    <button v-for="o in options" :key="o[0]" :class="{'fc-active':sort===o[0]}" @click="chooseSort(o[0])">{{o[1]}}</button>
   </view>
   <view class="fc-row">
    <button data-testid="circle-inbox" @click="go('inbox')"><LineIcon name="chatDots" :size="18" :color="ink"/>圈内消息<text v-if="data?.unread" class="fc-new">{{data.unread>99?'99+':data.unread}}</text></button>
    <button data-testid="circle-me" @click="go('profile')"><LineIcon name="person" :size="17" :color="ink"/>主页</button>
   </view>
  </view>
  <view class="fc-line fc-topics fc-filters">
   <view v-if="!pilot" class="fc-row fc-range">
    <button :class="{'fc-on':scope==='ALL'}" :aria-pressed="scope==='ALL'" @click="scope='ALL';apply()">全国</button>
    <button :class="{'fc-on':scope==='CITY'}" :aria-pressed="scope==='CITY'" @click="local">同城</button>
   </view>
   <picker v-else class="fc-nowrap" :range="['全国',...cities.map(c=>c.name)]" @change="Number($event.detail.value) ? selectCity(Number($event.detail.value)-1) : (scope='ALL',apply())">
    <view class="fc-row fc-chip fc-place"><LineIcon name="pin" :color="ink" :size="14"/>{{scope==='ALL'?'全国':area}}<LineIcon name="chevronDown" :size="12"/></view>
   </picker>
   <view class="fc-tabs fc-flex">
    <button :class="{'fc-on':category==='ALL'}" @click="category='ALL';apply()">全部</button>
    <button v-for="item in available" :key="item.code" :data-testid="'circle-'+item.code" :class="{'fc-on':category===item.code}" @click="category=item.code;apply()">{{item.label}}</button>
   </view>
  </view>
  <button v-if="problem" class="fc-bad fc-wide" @click="loadCities">{{problem}}，重试</button>
  <view v-if="data?.me?.banned" class="fc-bad">当前身份已被禁言，可继续浏览帖子。</view>
  <view v-if="error" class="fc-empty"><text>{{error}}</text><button class="fc-lite" @click="refresh()">重新加载</button></view>
  <view v-else-if="!data || loading" class="fc-empty">正在加载帖子…</view>
  <view v-else-if="!data.items.length" class="fc-empty">
   <text>{{keyword?'没有找到相关帖子':sort==='FOLLOWING'?'关注的人还没有匹配的帖子':'暂时没有匹配的帖子'}}</text>
   <button class="fc-lite" @click="category='ALL';sort='LATEST';scope='ALL';keyword='';filter='';apply()">查看全国最新</button>
  </view>
  <template v-else>
   <CircleCard v-for="post in data.items" :key="post.id" :post="post" :can-chat="data.canChat" @refresh="refresh()" @deleted="refresh()"/>
   <button v-if="data.hasMore" class="fc-wide fc-link" :disabled="more" @click="loadMore">{{more?'加载中…':moreError?'加载失败，点此重试':'查看更多帖子'}}</button>
   <button v-else class="fc-wide fc-sm" @click="apply"><LineIcon name="refresh" :size="15"/>刷新帖子</button>
  </template>
 </view>
</template>
<style scoped>
.fc .fc-current{color:white}
.fc .fc-titlebar{background:#083a3b;color:white;padding:8px 16px;gap:17px;font-size:20px;font-weight:700}
.fc .fc-post{background:white;color:var(--t);padding:0 12px;font-size:14px;border-radius:18px;min-height:32px}
.fc-tools{padding:8px 15px 0;background:white;color:var(--muted)}
.fc .fc-tools>.fc-row:first-child{gap:16px;font-size:15px}
.fc .fc-tools>.fc-row:last-child{gap:13px;font-size:13px}
.fc .fc-active{font-size:16px;font-weight:700;color:var(--fg)}
.fc .fc-filters{padding:9px 0 13px 13px;margin-bottom:7px}
.fc .fc-range{gap:0;border-right:1px solid var(--line);padding-right:6px;flex:none}
.fc .fc-range button{font-size:13px;min-height:32px;border-radius:8px;padding:0 8px}
.fc .fc-place{max-width:99px;gap:3px;padding:5px 7px;background:white;border-right:1px solid var(--line);border-radius:0}
.fc .fc-tabs{padding-right:14px}
@media(max-width:370px){.fc .fc-tools>.fc-row:first-child{gap:10px;font-size:14px}.fc .fc-tools>.fc-row:last-child{gap:7px;font-size:12px}.fc-tools{padding:8px 11px 0}}
</style>
