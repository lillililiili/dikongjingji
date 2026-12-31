<script setup lang="ts">
import { CREW_PREVIEW_ENABLED } from './application/circle-preview'
import {ref,computed,reactive} from 'vue'
import LineIcon from '../../shared/ui/LineIcon.vue'
import { useMedia } from './circle-media'
import {action,pilot,captureOwner,confirm,identityVersion,go,login,ink,path,canWrite,chatEnabled,report,stamp,token,errorText,say,labels,type Post} from './circle'
const props=defineProps<{post:Post;detail?:boolean;canChat?:boolean}>()
const emit=defineEmits<{refresh:[];deleted:[];reply:[]}>()
const owner=captureOwner()
const busy=ref(false)
const reacting=reactive({ LIKE:false, FAVORITE:false })
const {media,photo,failures,retryMedia}=useMedia()
const share=computed(()=>props.post.category==='SHARE')
const closeLabel=computed(()=>share.value?'撤下分享':'标记已解决')
const active=computed(()=>props.post.status==='PUBLISHED')
const self=computed(()=>props.post.mine||props.post.author.mine)
const pictures=computed(()=>props.detail?props.post.images:props.post.images.slice(0,3))
const person=()=>go('profile',{userId:props.post.author.userId,postId:props.post.id})
const open=()=>{if(!props.detail)go('post',{id:props.post.id})}
const account=()=>{ if(token())return true;login(path('post',{id:props.post.id}));return false }
async function change(kind:'LIKE'|'FAVORITE'|'FOLLOW'|'DELETE'|'CLOSE'){
 if(!account()||busy.value)return
 const p=props.post
 if(kind==='LIKE'||kind==='FAVORITE'){
  if(reacting[kind])return
  reacting[kind]=true
  const field=kind==='LIKE'?'liked':'favorited', n=kind==='LIKE'?'likes':'favorites'
  const value=!p[field]
  try{
   owner()
   await action(kind,{id:p.id,value})
   p[field]=value
   p[n]=Math.max(0,p[n]+(value?1:-1))
  }catch(e){say(errorText(e))}finally{reacting[kind]=false}
  return
 }
 busy.value=true
 try{
  if(kind==='DELETE'||kind==='CLOSE'){
   if(!await confirm(kind==='DELETE'?'删除这条帖子？':share.value?'撤下这条分享？':'将帖子标为已解决？', kind==='DELETE'?'删除后无法恢复。':'帖子会移出公开列表，仍可在我的帖子查看。'))return
   owner()
   await action(kind,{id:p.id,version:p.version})
   if(kind==='DELETE'){say('已删除');emit('deleted');return}
   emit('refresh');return
  }
  if(kind==='FOLLOW'){
   owner()
   await action('FOLLOW',{userId:p.author.userId,value:!p.author.following})
   emit('refresh');return
  }
 }catch(e){say(errorText(e))}finally{busy.value=false}
}
function menu(){
 if(!self.value){if(account())report({id:props.post.id});return}
 if(!canWrite) return void change('DELETE')
 const items=active.value?['编辑帖子',closeLabel.value,'删除帖子']:['编辑帖子','删除帖子']
 const version=identityVersion.value
 uni.showActionSheet({itemList:items,success:({tapIndex})=>{
  if(version!==identityVersion.value)return
  if(!tapIndex)go('edit',{id:props.post.id})
  else void change(items[tapIndex]==='删除帖子'?'DELETE':'CLOSE')
 }})
}
</script>
<template>
 <view class="fc-panel fc-card" :data-testid="'fc-card-'+post.id">
  <view class="fc-line">
   <button class="fc-left fc-flex fc-person" @click="person">
    <image v-if="post.author.avatarUrl" class="fc-avatar" mode="aspectFill" :src="media(post.author.avatarUrl)"/>
    <text v-else class="fc-avatar">{{post.author.name.slice(0,1)}}</text>
    <view class="fc-flex">
     <view class="fc-row"><text class="fc-cut fc-name">{{post.author.name}}</text><text v-if="post.author.verified" class="fc-badge">{{post.author.certified?'认证飞手':'飞手'}}</text></view>
     <text class="fc-sm fc-cut">{{post.cityName}} · {{stamp(post.createdAt)}}</text>
    </view>
   </button>
   <text v-if="self" class="fc-kind">{{share && post.status==='CLOSED'?'已撤下':labels[post.status]}}</text>
   <button v-else-if="canWrite" class="fc-smallbtn" :class="post.author.following?'fc-sm':'fc-link'" @click="change('FOLLOW')">{{post.author.following?'已关注':'＋ 关注'}}</button>
   <button class="fc-more" :aria-label="self?'管理帖子':'举报帖子'" @click="menu"><LineIcon name="more" :size="19" color="#77828c"/></button>
  </view>
  <view class="fc-content" :role="detail?'article':'link'" :tabindex="detail?-1:0" @click="open" @keydown.enter="open">
   <view class="fc-title"><text v-if="post.pinned" class="fc-kind">置顶</text><text v-else-if="post.recommended" class="fc-kind">精选</text><text class="fc-topic">{{post.categoryName}}</text>{{post.title}}</view>
   <text class="fc-copy" :class="{'fc-clamp':!detail}">{{post.body}}</text>
   <view v-if="post.workTime || post.budget" class="fc-row fc-wrap fc-specs">
    <text v-if="post.workTime">时间 {{post.workTime}}</text><text v-if="post.budget">{{post.budget.startsWith('预算')?'':'预算 '}}{{post.budget}}</text>
   </view>
  </view>
  <video v-if="post.video" :src="media(post.video,!active)" class="fc-video" :controls="true" :autoplay="false" :show-center-play-btn="true" />
  <view v-if="pictures.length" class="fc-photos" :class="{'fc-single':pictures.length===1,'fc-pair':pictures.length===2}">
   <button v-for="(url,index) in pictures" :key="url+index" class="fc-picture" aria-label="查看图片" @click="detail ? photo(url,post.images) : open()">
    <image :src="media(url,!active)" mode="aspectFill" lazy-load/>
    <text v-if="!detail && index===2 && post.images.length>3">+{{post.images.length-3}}</text>
   </button>
  </view>
  <button v-if="failures" class="fc-bad" @click="retryMedia">媒体加载失败，点此重试</button>
  <view v-if="post.reason || (!share && detail && (active || post.status==='PENDING'))" class="fc-note fc-date">{{active||post.status==='PENDING'?'有效至 ':''}}{{active||post.status==='PENDING'?stamp(post.expiresAt):''}}{{post.reason?' '+post.reason:''}}</view>
  <view v-if="active" class="fc-line fc-card-actions">
   <button v-if="canWrite" :disabled="reacting.LIKE" :aria-label="post.liked?'取消点赞':'点赞'" :class="{'fc-link':post.liked}" @click="change('LIKE')"><LineIcon name="heart" :size="18" :color="post.liked?ink:'#677581'" :fill="post.liked?ink:undefined"/>{{post.likes||'赞'}}</button>
   <button aria-label="评论" @click="detail?emit('reply'):open()"><LineIcon name="chat" :size="18" color="#677581"/>{{post.comments||'评论'}}</button>
   <button v-if="canWrite" :disabled="reacting.FAVORITE" :aria-label="post.favorited?'取消收藏':'收藏'" :class="{'fc-link':post.favorited}" @click="change('FAVORITE')"><LineIcon d="M6 3h12v18l-6-4-6 4z" :size="18" :color="post.favorited?ink:'#677581'" :fill="post.favorited?ink:undefined"/>{{post.favorites||'收藏'}}</button>
   <button v-if="!self && chatEnabled && canChat" class="fc-lite" @click="go('chat',{userId:post.author.userId})">私信</button>
   <button v-if="self" @click="change('CLOSE')">{{closeLabel}}</button>
  </view>
  <view v-if="self && detail" class="fc-row fc-divider">
   <button v-if="canWrite" class="fc-link" @click="go('edit',{id:post.id})">编辑帖子</button>
   <button class="fc-sm" @click="change('DELETE')">删除</button>
   <view class="fc-flex"/>
  </view>
  <button v-if="CREW_PREVIEW_ENABLED && !pilot && self && active && ['PILOT','PROJECT','PARTNER','TECH'].includes(post.category)"
    class="fc-main fc-wide" data-testid="crew-from-post" @click="go('request',{postId:post.id})">转为正式需求</button>
 </view>
</template>
<style scoped>
.fc .fc-card{padding-bottom:9px}
.fc-person{gap:10px;max-width:100%}
.fc-name{font-size:14px;font-weight:650}
.fc .fc-card-actions{margin:10px 0 -2px;gap:7px;color:var(--muted);font-size:13px}
.fc .fc-card-actions button{min-height:34px}
.fc .fc-card-actions .fc-lite{min-height:30px;font-size:13px;padding:3px 17px}
.fc .fc-more{width:24px;flex:none}
.fc .fc-smallbtn{font-size:13px}
.fc-title{text-wrap:balance;display:block;font-size:17px;font-weight:680;line-height:1.5;margin:12px 0 5px}
.fc-title .fc-kind,.fc-topic{vertical-align:2px;margin-right:7px}
.fc-topic{color:var(--t);font-size:13px}
.fc-copy{display:block;color:#394653;font-size:14px;line-height:1.65;white-space:pre-wrap}
.fc-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.fc-specs{font-size:13px;gap:5px 14px;margin-top:7px;color:var(--t)}
.fc .fc-photos.fc-single{grid-template-columns:minmax(0,1fr)}
.fc .fc-photos.fc-pair{grid-template-columns:repeat(2,minmax(0,1fr))}
.fc .fc-picture{position:relative}
.fc .fc-photos.fc-single .fc-picture image:not(.line-icon){aspect-ratio:16/9}
.fc .fc-picture text{position:absolute;right:7px;bottom:8px;background:#0009;color:white;border-radius:6px;padding:2px 6px;font-size:12px}
.fc-date{margin-top:10px}
</style>
