<script setup lang="ts">
import { CREW_PREVIEW_ENABLED } from './application/circle-preview'
import {ref,watch,computed} from 'vue'
import {api,send,go,back,action,captureOwner,confirm,login,token,path,report,ink,canWrite,chatEnabled,identityVersion,linkEnabled,personal,pilot,say,errorText,useCities,type Profile,type Post} from './circle'
import {useMedia} from './circle-media'
import CircleCard from './CircleCard.vue'
import LineIcon from '../../shared/ui/LineIcon.vue'
const props=defineProps<{args:Record<string,string>;active:boolean;person:Profile;posts:Post[];canChat:boolean;canLink:boolean;invitable:boolean}>()
const emit=defineEmits<{refresh:[]}>()
const owner=captureOwner()
const mine=computed(()=>props.person.mine)
const {media,photo,chooseMedia,failures,retryMedia}=useMedia()
const publicConfirmed=ref(false)
const tabs=[['MINE','我的帖子'],['FAVORITES','收藏'],['following','关注'],['followers','粉丝'],['blocked','黑名单']] as const
const tab=ref<typeof tabs[number][0]>('MINE'),busy=ref(false),loading=ref(false),err=ref('')
const list=ref<Post[]>([]),people=ref<Profile[]>([])
const target=()=>({userId:props.person.userId,postId:props.args.postId})
const edit=ref<Profile>(),skills=ref('')
const {loadCities,cities,problem}=useCities()
const options=computed(()=>[{code:'',name:'不显示'},...cities.value])
const hasMore=ref(false), loadingMore=ref(false)
let seq=0, page=0
async function load(append=false){
 const n=++seq
 err.value=''
 if(!mine.value || !props.active)return
 const requested=append?page+1:1
 loading.value=!append
 loadingMore.value=append
 try{
  const name=tab.value
  if(name==='MINE'|| name==='FAVORITES'){
   const r=await api('feed',{scope:name},requested)
   if(n!==seq)return
   list.value=append?[...list.value,...r.items]:r.items
   hasMore.value=r.hasMore
  }else{
   const r=await api(name,{},requested)
   if(n!==seq)return
   people.value=append?[...people.value,...r.items]:r.items
   hasMore.value=r.hasMore
  }
  page=requested
 }catch(e){if(n===seq)err.value=errorText(e)}
 finally{if(n===seq){loading.value=false;loadingMore.value=false}}
}
watch([tab,()=>props.person,()=>props.active],()=>load(),{immediate:true})
watch(()=>props.person.userId,()=>{edit.value=undefined;tab.value='MINE'})
function startEdit(){
 publicConfirmed.value=false
 void loadCities()
 edit.value={...props.person,name:props.person.version===0?'':props.person.name,works:[...props.person.works||[]]}
 skills.value=props.person.skills.join('、')
}
async function upload(avatar=false){
 if(!edit.value||busy.value)return
 busy.value=true
 try{
  const urls=await chooseMedia(false,avatar?1:6-edit.value.works.length)
  if(avatar)edit.value.avatarUrl=urls[0]||edit.value.avatarUrl
  else edit.value.works.push(...urls)
 }catch(e){say(errorText(e))}finally{busy.value=false}
}
async function save(){
 const p=edit.value
 if(!p||busy.value)return
 if(!p.name.trim())return say('请填写昵称')
 if(!publicConfirmed.value)return say('请确认公开范围')
 const tags=skills.value.split(/[，,、\n]/).map(s=>s.trim()).filter(Boolean)
 if(tags.length>8)return say('擅长领域最多 8 项')
 busy.value=true
 try{
  owner()
  await send('profile',{
   name:p.name.trim(),avatarUrl:p.avatarUrl,bio:p.bio.trim(),equipment:p.equipment.trim(),
   works:p.works,cityCode:p.cityCode,skills:tags,version:p.version,publicConfirmed:true,
  })
  edit.value=undefined;emit('refresh');say('已保存资料')
 }catch(e){say(errorText(e))}finally{busy.value=false}
}
function signed(){
 if(token())return true
 login(path('profile',target()))
 return false
}
async function toggle(p:Profile,kind:'BLOCK'|'FOLLOW'){
 if(!signed()||busy.value)return
 const value=kind==='BLOCK'?!p.blocked:!p.following
 if(kind==='BLOCK' && value && !await confirm('加入黑名单？','加入后将取消互相关注，双方将看不到彼此的帖子和私信，无法发送新消息。'))return
 busy.value=true
 try{
  owner()
  await action(kind,{userId:p.userId,value})
  if(kind==='BLOCK' && value && !mine.value){
   say('已加入黑名单')
   back()
  }else emit('refresh')
 }
 catch(e){say(errorText(e))}
 finally{busy.value=false}
}
function more(){
 if(!signed())return
 const p=props.person
 const version=identityVersion.value
 uni.showActionSheet({itemList:['举报用户',p.blocked?'移出黑名单':'加入黑名单'],success:({tapIndex})=>version===identityVersion.value && (tapIndex?toggle(p,'BLOCK'):report({userId:p.userId}))})
}
</script>
<template>
 <view v-if="edit" class="fc-panel">
  <view class="fc-line">
   <text class="fc-strong">编辑资料</text>
   <button class="fc-sm" :disabled="busy" @click="edit=undefined">取消编辑</button>
  </view>
  <view class="fc-row fc-divider">
   <image v-if="edit.avatarUrl" :src="media(edit.avatarUrl,true)" mode="aspectFill" class="fc-avatar"/>
   <button class="fc-link" :disabled="busy" @click="upload(true)">更换头像</button>
  </view>
  <text class="fc-label">昵称</text><input v-model="edit.name" class="fc-input" :maxlength="20"/>
  <text class="fc-label">常驻城市</text>
  <picker :range="options.map(c=>c.name)" @change="edit.cityCode=options[Number($event.detail.value)].code"><view class="fc-input">{{options.find(c=>c.code===edit?.cityCode)?.name||'请选择'}} ›</view></picker>
  <button v-if="problem" class="fc-bad" @click="loadCities">{{problem}}，重试</button>
  <text class="fc-label">个人简介</text>
  <textarea v-model="edit.bio" class="fc-area" :maxlength="200" placeholder="介绍你的经历，请勿公开联系方式"/>
  <text class="fc-label">擅长领域</text>
  <input v-model="skills" class="fc-input" :maxlength="140" placeholder="用顿号分隔，如航拍、测绘，最多 8 项"/>
  <text class="fc-label">常用设备</text>
  <input v-model="edit.equipment" class="fc-input" :maxlength="100" placeholder="输入设备名称或型号"/>
  <text class="fc-label">代表作品</text>
  <view class="fc-photos">
   <view v-for="(url,i) in edit.works" :key="url+i" class="fc-file">
    <image :src="media(url,true)" mode="aspectFill" @click="photo(url,edit.works)"/>
    <button class="fc-remove" aria-label="移除作品" @click="edit.works.splice(i,1)"><LineIcon name="close" color="#fff" :size="17"/></button>
   </view>
  </view>
  <button class="fc-link" :disabled="busy || edit.works.length>=6" @click="upload(false)">＋ 添加图片 {{edit.works.length}}/6</button>
  <button v-if="failures" class="fc-bad" @click="retryMedia">加载失败，点此重试</button>
  <view class="fc-note fc-divider">资料仅用于飞行圈公开主页，请勿填写电话、微信或工作联系方式。</view>
  <button class="fc-row fc-agree" role="checkbox" :aria-checked="publicConfirmed" @click="publicConfirmed=!publicConfirmed">
   <text class="fc-choice" :class="{'fc-choice--on':publicConfirmed}">{{publicConfirmed?'✓':''}}</text>
   确认公开以上圈内资料
  </button>
  <button class="fc-main fc-wide" :disabled="busy||!publicConfirmed" @click="save">保存资料</button>
 </view>
 <template v-else>
  <view class="fc-panel fc-profile">
   <view class="fc-row">
    <image v-if="person.avatarUrl" :src="media(person.avatarUrl)" class="fc-avatar" mode="aspectFill" @click="photo(person.avatarUrl)"/>
    <text v-else class="fc-avatar">{{person.name.slice(0,1)}}</text>
    <view class="fc-flex">
     <view class="fc-row fc-wrap">
      <text class="fc-strong">{{person.name}}</text>
      <text v-if="person.isPilot" class="fc-badge">{{person.certified?'认证飞手':'飞手'}}</text>
     </view>
     <text class="fc-note">{{person.cityName?person.cityName+'　':''}}{{person.followers}} 粉丝　{{person.followingCount}} 关注</text>
    </view>
    <button v-if="mine && canWrite" class="fc-link" @click="startEdit">编辑资料</button>
    <button v-else-if="!mine" @click="more" aria-label="更多操作"><LineIcon name="more"/></button>
   </view>
   <view v-if="person.banned" class="fc-alert">该账号已被限制发言</view>
   <view v-if="person.bio" class="fc-desc">{{person.bio}}</view>
   <view v-if="person.skills.length" class="fc-row fc-wrap fc-desc">
    <text v-for="s in person.skills" :key="s" class="fc-kind">{{s}}</text>
   </view>
   <view v-if="person.equipment" class="fc-desc"><text class="fc-sm">常用设备　</text>{{person.equipment}}</view>
   <view v-if="person.works?.length" class="fc-photos">
    <image v-for="url in person.works" :key="url" :src="media(url)" mode="aspectFill" @click="photo(url,person.works)"/>
   </view>
   <view v-if="mine && linkEnabled && canLink" class="fc-line fc-divider">
    <button class="fc-link" data-testid="circle-link-open" @click="go('link')"><LineIcon name="swap" :color="ink" :size="17"/>身份关联</button>
    <text v-if="pilot" class="fc-note">{{personal?'个人身份':'独立工作身份'}}</text>
   </view>
   <view v-if="mine && CREW_PREVIEW_ENABLED && !personal" class="fc-line fc-divider">
    <button class="fc-link" data-testid="crew-work" @click="go('work')">{{pilot?'主飞手安排':'作业邀请'}} ›</button>
   </view>
   <view v-if="!mine && person.blocked" class="fc-divider"><button class="fc-lite" @click="toggle(person,'BLOCK')">移出黑名单</button></view>
   <view v-else-if="!mine && !person.banned && (canWrite || (chatEnabled && canChat) || (CREW_PREVIEW_ENABLED && invitable))" class="fc-row fc-wrap fc-divider">
    <button v-if="canWrite" class="fc-lite" @click="toggle(person,'FOLLOW')">{{person.following?'已关注':'＋ 关注'}}</button>
    <button v-if="CREW_PREVIEW_ENABLED && !pilot && invitable" class="fc-main" data-testid="crew-invite" @click="go('request',{userId:person.userId})">邀请他来作业</button>
    <button v-if="chatEnabled && canChat" class="fc-lite fc-flex" @click="go('chat',{userId:person.userId})">私信</button>
   </view>
  </view>
  <template v-if="mine">
   <view class="fc-tabs fc-topics"><button v-for="t in tabs" :key="t[0]" :class="{'fc-on':t[0]===tab}" @click="tab=t[0]">{{t[1]}}</button></view>
   <view v-if="err" class="fc-empty"><text>{{err}}</text><button class="fc-lite" @click="load()">重试</button></view>
   <view v-else-if="loading" class="fc-empty">正在加载…</view>
   <template v-else-if="tab==='MINE'||tab==='FAVORITES'">
    <CircleCard v-for="p in list" :key="p.id" :post="p" :can-chat="canChat" @refresh="load()" @deleted="load()"/>
    <view v-if="!list.length" class="fc-empty">{{tab==='MINE'?'还未发布帖子':'还没有收藏帖子'}}</view>
   </template>
   <view v-else class="fc-panel">
    <view v-for="p in people" :key="p.userId" class="fc-line fc-rule">
     <button class="fc-flex fc-left" :disabled="tab==='blocked'" @click="go('profile',{userId:p.userId})">
      <image v-if="p.avatarUrl" :src="media(p.avatarUrl)" mode="aspectFill" class="fc-avatar"/>
      <text v-else class="fc-avatar">{{p.name.slice(0,1)}}</text>
      <text class="fc-cut">{{p.name}}</text>
     </button>
     <button v-if="canWrite || tab==='blocked'" class="fc-link" @click="toggle(p,tab==='blocked'?'BLOCK':'FOLLOW')">{{tab==='blocked'?'移出黑名单':p.following?'已关注':'＋ 关注'}}</button>
    </view>
    <view v-if="!people.length" class="fc-empty">这里还没有人</view>
   </view>
   <button v-if="hasMore && !loading && !err" class="fc-wide fc-link" :disabled="loadingMore" @click="load(true)">{{loadingMore?'加载中…':'查看更多'}}</button>
  </template>
  <template v-else>
   <view class="fc-topics fc-strong">公开帖子</view>
   <CircleCard v-for="p in posts" :key="p.id" :post="p" :can-chat="canChat" @refresh="emit('refresh')"/>
   <view v-if="!posts.length" class="fc-empty">暂无可见帖子</view>
   <slot/>
  </template>
 </template>
</template>
<style scoped>
.fc .fc-profile{background:linear-gradient(165deg,var(--soft),white 57%);padding-top:23px}
.fc .fc-profile .fc-avatar{width:58px;height:58px;line-height:58px;font-size:23px}
.fc-desc{margin-top:12px;line-height:1.7}
.fc .fc-agree{min-height:48px;gap:9px}
.fc-choice{display:inline-block;width:17px;height:17px;border:1px solid #87919c;border-radius:5px;line-height:17px;color:white;text-align:center;font-weight:bold}
.fc-choice--on{background:var(--a);border-color:var(--a)}
</style>
