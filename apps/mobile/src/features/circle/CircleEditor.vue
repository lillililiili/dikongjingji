<script setup lang="ts">
import {computed,ref,reactive} from 'vue'
import { useMedia } from './circle-media'
import {errorText,submission,say,path,useCities,confirm,ink,type Post,type Feed} from './circle'
import LineIcon from '../../shared/ui/LineIcon.vue'
const props=defineProps<{post?:Post;categories:Feed['categories'];args:Record<string,string>}>()
const {loadCities,cities,problem}=useCities()
const saved=props.post
const {media,photo,chooseMedia,failures,retryMedia}=useMedia()
const save=submission('save')
const preferred = props.args.category || 'SHARE'
const category = ref(saved?.category || (props.categories.some(c=>c.code===preferred) ? preferred : props.categories[0]?.code||''))
const share=computed(()=>category.value==='SHARE')
const hints:Record<string,[string,string]>={
 SHARE:['给作品或飞行故事起个标题','分享一次飞行经历、航拍作品或实用心得。遇到问题想请教飞友，可选「技术交流」。'],
 PROJECT:['能提供什么服务？','介绍你擅长的作业类型、可接单地点、设备和档期。'],
 PILOT:['在哪里、需要几名飞手？','说明作业类型、人数、设备要求和交付成果，便于飞手判断档期。'],
 EQUIPMENT:['想找什么设备？','描述用途、型号、数量，以及购买或租赁意向。'],
 TRANSFER:['转让什么设备？','说明型号、成色、使用情况、配件与交接方式，请如实描述。'],
 TECH:['说说你的技术问题或经验','写明设备型号、使用场景、遇到的问题和尝试过的办法，也可以分享技术心得。'],
 TRAINING:['想交流什么培训话题？','介绍学习方向、培训内容和想了解的问题。'],
 PARTNER:['寻找哪类合作伙伴？','介绍已有资源、合作目标和希望对方提供的支持。'],
}
const hint = computed(()=>hints[category.value]||['填写标题','描述想交流的内容'])
const locationLabel = computed(()=>options.value.find(o=>o.code===form.cityCode)?.name)
const current = computed(()=>props.categories.find(c=>c.code===category.value))

const form=reactive({title:saved?.title||'', body:saved?.body||'',cityCode:saved?.cityCode||props.args.cityCode||'ALL',workTime:saved?.workTime||'',budget:saved?.budget||'',images:[...saved?.images||[]],video:saved?.video||''})
const options=computed(()=>[{name:'全国',code:'ALL'},...cities.value])
const date=(days:number)=>new Date(Date.now()+days*86400000+28800000).toISOString().slice(0,10)
const end=ref(saved?.expiresAt && +new Date(saved.expiresAt)>Date.now()?new Date(+new Date(saved.expiresAt)+28800000).toISOString().slice(0,10):date(30))
const error=ref(''),busy=ref(false)
void loadCities()
async function upload(video:boolean){
 if(busy.value)return
 busy.value=true
 try{
  const urls=await chooseMedia(video,video?1:9-form.images.length)
  if(video)form.video=urls[0]||form.video
  else form.images.push(...urls)
 }catch(e){say(errorText(e))}
 finally{busy.value=false}
}
async function submit(){
 error.value=''
 if(!props.categories.some(c=>c.code===category.value)){error.value='请选择开放的帖子分类';return}
 if(!form.title.trim()||!form.body.trim()){error.value='请填写标题和正文';return}
 if(!locationLabel.value){error.value='请选择当前已开放的城市或全国';return}
 if(busy.value)return
 busy.value=true
 try{
  if(saved?.status==='PUBLISHED' && !await confirm('重新提交审核？','原帖将暂时移出公开列表，审核通过后恢复展示。'))return
  const result=await save({...form,title:form.title.trim(),body:form.body.trim(),category:category.value,expiresAt:share.value?undefined:end.value,budget:share.value?'':form.budget.trim(),workTime:share.value?'':form.workTime.trim(),id:saved?.id,version:saved?.version,images:form.images,video:form.video})
  uni.redirectTo({url:path('post',{id:result.post.id}),success:()=>say('已提交审核')})
 }catch(e){error.value=errorText(e)}
 finally{busy.value=false}
}
</script>
<template>
 <view class="fc-editor">
  <view class="fc-panel">
   <view class="fc-line"><text class="fc-strong">选择分类</text><text class="fc-sm">单选</text></view>
   <view class="category-grid">
    <button v-for="c in categories" :key="c.code" class="fc-chip" :data-testid="'fc-category-'+c.code" :class="{'fc-on':category===c.code}" :aria-pressed="category===c.code" @click="category=c.code">{{c.label}}</button>
   </view>
   <text v-if="!current" class="fc-bad">该分类暂不可用，请选择其他分类</text>
   <text v-else-if="share" class="fc-note">分享作品与经验。需要技术求助时，请选「技术交流」。</text>
   <text v-else-if="category==='TECH'" class="fc-note">可以向飞友提问，问题解决后可标为已解决。</text>
   <text v-else class="fc-note">帖子用于供需交流。确定合作后，请另行确认正式需求。</text>
  </view>
  <view class="fc-panel">
   <input v-model="form.title" class="fc-input fc-title" :maxlength="60" :placeholder="hint[0]" aria-label="帖子标题"/>
   <textarea v-model="form.body" class="fc-area" :maxlength="2000" :placeholder="hint[1]" aria-label="帖子正文"/>
   <view class="fc-line"><text class="fc-sm">请勿留下电话、微信或外部链接</text><text class="fc-sm">{{form.body.length}}/2000</text></view>
   <view v-if="form.images.length" class="fc-photos">
    <view v-for="(url,i) in form.images" :key="url+i" class="fc-file">
     <image :src="media(url,true)" mode="aspectFill" @click="photo(url,form.images)"/>
     <button class="fc-remove" aria-label="移除图片" @click="form.images.splice(i,1)"><LineIcon name="close" color="#fff" :size="17"/></button>
    </view>
   </view>
   <button v-if="failures" class="fc-bad" @click="retryMedia">媒体加载失败，点此重试</button>
   <video v-if="form.video" :src="media(form.video,true)" class="fc-video" controls/>
   <view class="fc-row fc-divider">
    <button class="fc-lite" :disabled="form.images.length>=9||busy" @click="upload(false)"><LineIcon name="image" :size="17" :color="ink"/>图片 {{form.images.length}}/9</button>
    <button class="fc-lite" :disabled="busy" @click="form.video?form.video='':upload(true)"><LineIcon name="play" :size="17" :color="ink"/>{{form.video?'移除视频':'添加视频'}}</button>
   </view>
   <text class="fc-sm">JPG、PNG 图片每张最多 5 MB，MP4、MOV 视频最多 50 MB</text>
  </view>
  <view class="fc-panel">
   <view class="fc-line">
    <text>发布范围</text>
    <picker :range="options.map(o=>o.name)" @change="form.cityCode=options[Number($event.detail.value)].code"><view class="fc-link">{{locationLabel || '请选择'}}  ›</view></picker>
   </view>
   <button v-if="problem" class="fc-bad" @click="loadCities">{{problem}}，点击重试</button>
   <template v-if="!share">
   <view class="fc-line fc-divider">
    <text>有效至</text>
    <picker mode="date" :value="end" :start="date(0)" :end="date(364)" @change="end=String($event.detail.value)"><view class="fc-link">{{end}}  ›</view></picker>
   </view>
   <text class="fc-label">时间（选填）</text>
   <input v-model="form.workTime" class="fc-input" :maxlength="60" placeholder="如 下周三上午，预计 3 小时"/>
   <text class="fc-label">预算（选填）</text>
   <input v-model="form.budget" class="fc-input" :maxlength="60" placeholder="填写金额及单位，或面议"/>
   </template>
   <view class="fc-alert">通过审核后展示在飞行圈{{current?'「'+current.label+'」':''}}。{{share?'作品不会自动过期，可在我的帖子里撤下。':'到期后停止公开展示。'}}</view>
   <text v-if="error" class="fc-bad" role="alert">{{error}}</text>
   <button class="fc-main fc-wide" :disabled="busy||!current" data-testid="fc-submit" @click="submit">{{busy?'请稍候…':'提交审核'}}</button>
  </view>
 </view>
</template>
<style scoped>
.fc .fc-title{font-size:18px;font-weight:650;background:white;padding:0;margin-bottom:7px}
.fc .fc-area{height:120px;background:white;padding:5px 0}
.fc .fc-main{margin-top:8px}
.category-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px 6px;margin:14px 0 11px}
.fc .category-grid .fc-chip{padding:7px 2px;font-size:13px;white-space:normal;overflow-wrap:anywhere;min-height:36px}
.fc .category-grid .fc-on{box-shadow:inset 0 0 0 1px var(--a)}
.fc .fc-editor .fc-panel{margin-bottom:7px}
.fc .fc-editor .fc-sm{font-size:12px}
.fc .fc-editor .fc-note{font-size:12px}
.fc .fc-editor .fc-title{font-size:17px;height:40px}
.fc .fc-editor .fc-area{font-size:15px;line-height:1.65}
.fc .fc-editor .fc-main{font-size:16px}
@media(max-width:350px){.fc .category-grid .fc-chip{font-size:12px}.fc .fc-editor .fc-sm{font-size:11px}}
</style>
