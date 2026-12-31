<script setup lang="ts">
import {nextTick,ref} from 'vue'
import CircleCard from './CircleCard.vue'
import { useMedia } from './circle-media'
import {back,login,path,token,submission,canWrite,go,report,say,stamp,errorText,type Post,type Remark} from './circle'
const props=defineProps<{post:Post;comments:Remark[];canChat:boolean}>()
const emit=defineEmits<{refresh:[]}>()
const {media}=useMedia()
const comment=submission('comment')
const text=ref(''),target=ref<Remark>(),busy=ref(false),focus=ref(false)
const signin=()=>login(path('post',{id:props.post.id}))
async function reply(item?:Remark){
 if(!canWrite)return
 if(!token())return signin()
 target.value=item;focus.value=false;await nextTick();focus.value=true
}
async function submit(){
 if(!canWrite)return
 if(!token())return signin()
 if(busy.value || !text.value.trim())return
 busy.value=true
 try{
  await comment({postId:props.post.id,body:text.value.trim(),parentId:target.value?.id})
  text.value='';target.value=undefined;emit('refresh');say('评论已发送')
 }catch(e){say(errorText(e))}finally{busy.value=false}
}
</script>
<template>
 <view style="padding-bottom:90px">
  <CircleCard :post="post" :can-chat="canChat" detail @refresh="emit('refresh')" @deleted="back" @reply="reply()"/>
  <view v-if="post.status==='PENDING'" class="fc-panel fc-note">帖子正在审核，当前仅自己可见。审核结果可在个人主页的「我的帖子」查看。</view>
  <view class="fc-panel">
   <text class="fc-strong">评论 {{post.comments}}</text>
   <view v-if="!comments.length" class="fc-empty">{{post.status==='PUBLISHED'?'还没有评论，聊聊你的看法吧':'暂无评论'}}</view>
   <view v-for="item in comments" :key="item.id" class="fc-rule">
    <view class="fc-line">
     <button class="fc-flex fc-left" @click="go('profile',{userId:item.author.userId,postId:post.id})">
      <image v-if="item.author.avatarUrl" class="fc-avatar" :src="media(item.author.avatarUrl)" mode="aspectFill"/>
      <text v-else class="fc-avatar">{{item.author.name.slice(0,1)}}</text>
      <text class="fc-cut">{{item.author.name}}</text>
     </button>
     <text class="fc-sm">{{stamp(item.createdAt)}}</text>
    </view>
    <view style="padding-left:42px">
     <text v-if="item.parentId" class="fc-sm">回复 {{comments.find(x=>x.id===item.parentId)?.author.name||'已隐藏的评论'}}　</text>
     <text>{{item.body}}</text>
     <view class="fc-row">
      <button v-if="canWrite && post.status==='PUBLISHED'" class="fc-link" @click="reply(item)">回复</button>
      <button v-if="!item.author.mine" class="fc-sm" @click="report({id:post.id,commentId:item.id})">举报</button>
     </view>
    </view>
   </view>
  </view>
  <slot/>
  <view v-if="canWrite && post.status==='PUBLISHED'" class="fc-bottom">
   <view v-if="target" class="fc-line"><text class="fc-sm fc-cut">回复 {{target.author.name}}</text><button class="fc-sm" @click="target=undefined">取消回复</button></view>
   <view v-if="token()" class="fc-row">
    <input v-model="text" class="fc-input fc-flex" :focus="focus" :maxlength="500" placeholder="写评论…" confirm-type="send" @confirm="submit"/>
    <button class="fc-main" :disabled="busy||!text.trim()" @click="submit">发送</button>
   </view>
   <button v-else class="fc-main fc-wide" @click="signin">登录后参与讨论</button>
  </view>
 </view>
</template>
