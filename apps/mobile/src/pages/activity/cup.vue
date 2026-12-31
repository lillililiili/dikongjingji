<script setup lang="ts">
import { ref, computed, reactive } from 'vue'
import { onLoad, onShow, onHide } from '@dcloudio/uni-app'
import qrcode from 'qrcode-generator'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { accountToken, signIn, visitContestMedia } from '@/features/activity/cup'
import { competition, cupUrl, prettyTime, goCup, printFields, otherFields, blankPlayer, myTeams, readEvent,
  fileUrl, printing, requestId, type Cup, type Entry, type Certificate } from '@/features/activity/cup'
import ContestRulePage from '@/features/activity/presentation/ContestRulePage.vue'
import AwardRenderer from '@/features/activity/presentation/AwardRenderer.vue'
import { useArtwork } from '@/features/activity/artwork'
import { buildActivityDetailUrl } from '@/features/activity/navigation/activity-routes'
const activityId=ref(''),sessionId=ref('')
const titles={home:'赛事详情',apply:'参赛报名',record:'参赛记录',claim:'领取证书',rules:'通知与竞赛规则',sample:'试填电子证书'}
type Mode=keyof typeof titles
const mode=ref<Mode>('home'),id=ref(''),event=ref<Cup>(),items=ref<Entry[]>([])
const ready=ref(false),pending=ref(false),failure=ref(''),issue=ref(''),chosen=ref(0)
const authorized=ref(false)
const claim=ref(''),trial=reactive(blankPlayer())
const form=reactive({team:'',region:'',group:'',members:[blankPlayer()],guardianConfirmed:false,consent:false,requestId:requestId()})
const draftVersion=ref<number>(), initialized=ref(false)
const record=computed(()=>items.value.find(it=>it.id===id.value))
const players=computed(()=>event.value?printFields(event.value):[])
const extra=computed(()=>event.value?otherFields(event.value):[])
const game=computed(()=>event.value?.sessions.find(s=>s.id===sessionId.value))
const team=computed(()=>(event.value?.size||1)>1)
const steps=['提交报名','资格审核','现场签到','成绩与证书']
const stage=computed(()=>['待审核','待补充','待签到','已签到','已发布'].indexOf(record.value?.status||''))
const progress=computed(()=>Math.max(0,stage.value-1))
const currentCert=computed<Certificate|undefined>(()=>{
  if(mode.value==='sample'){
    if(!event.value?.certEnabled||players.value.some(f=>!trial[f.key].trim()))return
    return {...trial,award:event.value.awards[0],number:''}
  }
  return record.value?.certs[chosen.value]
})
const {image,save:saveImage,error:artError,frame,receive:receiveArtwork}=useArtwork(()=>event.value&&printing(event.value,record.value),()=>currentCert.value)
const codeImage=computed(()=>{
  const key=record.value?.code
  if(!key)return ''
  const qr=qrcode(0,'M')
  qr.addData(key,'Numeric');qr.make()
  return qr.createDataURL(7,20)
})
const statusText=computed(()=>{
  const r=record.value
  if(!r)return ''
  switch(r.status){
    case '待审核':return '已收到报名。组委会核对参赛资格后，将在这里发放参赛凭证。'
    case '待补充':return '请根据审核意见修改资料，重新提交。'
    case '待签到':return '请按时到场，向工作人员出示下方参赛凭证。'
    case '已签到':return r.reason?'成绩已撤回，请等待重新发布。':'签到成功，赛后可在这里查看成绩和电子证书。'
    case '已发布':return r.certs.length?'电子证书已生成，可保存图片或下载 PDF。':'比赛成绩已公布，本次未生成获奖证书。'
    case '已撤回':return '这张证书已撤回，请联系发证方。'
    default:return '报名已取消。'
  }
})
function back(){
  if(getCurrentPages().length>1)uni.navigateBack()
  else if(event.value)uni.redirectTo({url:buildActivityDetailUrl(event.value.id,event.value.city)})
  else uni.reLaunch({url:'/pages/home/index'})
}
function open(target:Mode,refId=''){
  if(['apply','claim','record'].includes(target)&&!accountToken())return signIn(cupUrl(target,refId,activityId.value,sessionId.value))
  goCup(target,refId,activityId.value,sessionId.value)
}
function showRecord(row:Entry){
  uni.redirectTo({url:cupUrl('record',row.id,row.activityId)})
}
function report(url:string){visitContestMedia(url)}
function preview(src:string){
  uni.previewImage({urls:[src],current:src})
}
function copySchool(i:number){
  const first=form.members[0]
  if(!first.teacher.trim()&&!first.school.trim())return hint('请先填写第一位队员的相关信息')
  Object.assign(form.members[i],{school:first.school,teacher:first.teacher})
  issue.value=''
}
function hint(text:string){
  issue.value=text
  uni.showToast({title:text,icon:'none',duration:1900})
}
let revision=0
async function read(){
  const n=++revision
  const authenticated=accountToken()
  failure.value=''
  try{
    if(!authenticated && ['record','apply','claim'].includes(mode.value))return signIn(cupUrl(mode.value,id.value,activityId.value,sessionId.value))
    if(mode.value==='claim'&&!activityId.value){ready.value=true;return}
    const result=id.value?await myTeams(id.value):{event:await readEvent(activityId.value,'',mode.value==='rules'),items:[]}
    if(n!==revision)return
    const current=result.event
    if(!current)throw new Error('该赛事目前不可用')
    event.value=current
    activityId.value=current.id
    items.value=result.items
    if(mode.value==='home'){
      uni.redirectTo({url:buildActivityDetailUrl(current.id,current.city)})
      return
    }
    if(mode.value==='record'&&!record.value)throw new Error('当前账号下没有这条记录')
    if(mode.value==='sample'&&!current.certEnabled)throw new Error('本场未开放证书预览')
    if(mode.value==='apply'){
      if(id.value){
        const r=record.value
        if(!r||r.status!=='待补充')throw new Error('报名状态有变动，请返回参赛记录查看')
        sessionId.value=r.sessionId||''
        if(!initialized.value){
          Object.assign(form,{team:r.team,region:r.region,group:r.group,members:r.members.map(m=>({...m}))})
          draftVersion.value=r.version
        }
      }else if(!initialized.value){
        form.members=Array.from({length:current.size},()=>blankPlayer())
        if(current.groups.length===1)form.group=current.groups[0]
        if(current.regions.length===1)form.region=current.regions[0]
      }
      initialized.value=true
    }
    if(!record.value?.certs[chosen.value])chosen.value=0
    ready.value=true
  }catch(e){
    if(n!==revision)return
    failure.value=(e as Error).message
    if((e as {status?:number}).status===401)failure.value='请登录后继续'
  }
}
async function save(ext:'pdf'|'png'){
  const current=currentCert.value
  if(!current)return
  try{
    if(current.number)await competition('export',{number:current.number})
    if(currentCert.value?.number===current.number)saveImage(ext)
  }catch(e){hint((e as Error).message);void read()}
}
function retry(){if(failure.value==='请登录后继续')signIn(cupUrl(mode.value,id.value,activityId.value,sessionId.value));else void read()}
async function act(action:string,body:Record<string,unknown>){
  if(pending.value)return
  issue.value='';pending.value=true
  try{
    const row=await competition<Entry>(action,{requestId:requestId(),...body,activityId:activityId.value,sessionId:sessionId.value})
    if(action==='withdraw'){await read();return}
    if(action==='signup'&&id.value){
      uni.navigateBack()
    }else showRecord(row)
    uni.showToast({title:action==='claim'?'已领取证书':'报名已提交',icon:'success'})
  }catch(e){hint((e as Error).message);if((e as {status?:number}).status===401)signIn(cupUrl(mode.value,id.value,activityId.value,sessionId.value))}
  finally{pending.value=false}
}
function signup(){
  const current=event.value
  if(!current||!game.value)return hint('请返回选择场次')
  if(team.value&&!form.team.trim())return hint('请填写队名')
  if(current.groups.length&&!form.group)return hint('请选择组别')
  if(current.regions.length&&!form.region)return hint('请选择参赛地区')
  for(const [i,m] of form.members.entries()){
    for(const f of players.value)if(!m[f.key].trim())return hint('请填写参赛者 '+(i+1)+' 的'+f.label)
    for(const key of extra.value)if(!m.extra[key]?.trim())return hint('请填写'+key)
  }
  if(form.members.some(player=>player.minor)&&!form.guardianConfirmed)return hint('请确认监护人授权')
  if(!form.consent)return hint('请先阅读并确认参赛须知')
  void act('signup',{...form,revision:current.version,noticeVersion:current.activityVersion,id:id.value,version:draftVersion.value})
}
function withdraw(){
  const r=record.value!
  uni.showModal({title:'确定取消报名？',content:'取消后参赛凭证将失效，报名记录仍可查看。',confirmText:'取消报名',cancelText:'保留报名',
    success:res=>{if(res.confirm) void act('withdraw',{id:r.id,version:r.version})}})
}
function receive(){
  if(!/^[a-f0-9]{12}$/i.test(claim.value.trim()))return hint('请填写 12 位领取码')
  if(!authorized.value)return hint('请确认领取身份')
  void act('claim',{claim:claim.value,authorized:true})
}
onLoad(q=>{
  if(q?.view && Object.prototype.hasOwnProperty.call(titles,q.view))mode.value=q.view as Mode
  id.value=q?.id||'';activityId.value=q?.activityId||'';sessionId.value=q?.sessionId||''
})
onShow(()=>{void read()})
onHide(()=>{revision++;ready.value=false})
</script>

<template>
  <view class="contest-page">
    <!-- #ifdef APP-PLUS -->
    <AwardRenderer :frame="frame" @result="receiveArtwork" />
    <!-- #endif -->
    <AppPageHeader :title="titles[mode]" test-id="cup" plain centered @back="back">
      <template #actions>
        <button v-if="mode==='home'" class="link" @click="open('claim')">领取证书</button>
        <button v-if="mode==='record'" class="link" @click="read"><LineIcon name="refresh" :size="15"/> 刷新</button>
        <button v-if="mode==='rules'&&event?.rules" class="link" @click="report(fileUrl(event,event.rules))">原件</button>
      </template>
    </AppPageHeader>
    <view v-if="failure" class="pad center"><text>{{failure}}</text><button class="ghost" @click="retry">{{failure==='请登录后继续'?'去登录':'重试'}}</button></view>
    <view v-else-if="!ready" class="pad center">正在加载赛事信息…</view>
    <view v-else-if="mode==='claim'" class="pad">
      <view class="card">
        <text class="h2">凭码领取电子证书</text>
        <text v-if="event" class="strong">{{event.title}}</text>
        <text class="sub">填写主办方提供的 12 位领取码，领取后可在「我的 → 活动报名 → 已完成」查看。</text>
        <input v-model="claim" class="claim" maxlength="12" placeholder="请输入领取码" @confirm="receive"/>
        <button class="consent" role="checkbox" :aria-checked="authorized" @click="authorized=!authorized">
          <view class="box" :class="{checked:authorized}"><LineIcon v-if="authorized" name="check" color="#fff" :size="16"/></view>
          我是获奖人本人、监护人或获授权的代办人
        </button>
        <button class="primary" :disabled="pending||!authorized" @click="receive">确认领取</button>
      </view>
      <text class="sub">线上参赛者获奖后自动收到证书，无需领取码。</text>
    </view>
    <view v-else-if="!event" class="pad center">活动暂不可用</view>
    <view v-else-if="mode==='rules'" class="pad">
      <view class="card">
        <text class="h3">{{event.title}}</text>
        <view v-if="event.groups.length" class="guide">组别　{{event.groups.join('、')}}</view>
        <view v-if="event.awards.length" class="guide">奖项　{{event.awards.join('、')}}</view>
        <view v-if="event.text" class="guide" style="white-space:pre-wrap;overflow-wrap:anywhere">{{event.text}}</view>
        <image v-for="pic in event.pictures" :key="pic" :src="fileUrl(event,pic)" mode="widthFix" style="width:100%" @click="preview(fileUrl(event,pic))"/>
        <view v-if="event.notice" class="guide"><text class="strong">报名须知</text><text>{{event.notice}}</text></view>
        <text v-if="event.pages.length" class="sub">通知与规则 · 共 {{ event.pages.length }} 页</text>
        <template v-else-if="event.rules">
          <text class="sub">当前文件暂不支持逐页预览，可查看 PDF 原件。</text>
          <button class="ghost" @click="report(fileUrl(event,event.rules))">查看通知与规则 PDF</button>
        </template>
      </view>
      <text v-if="event.ended" class="sub">本场已结束，通知仅供回顾。</text>
      <ContestRulePage v-for="page in event.pages" :key="page.src" :number="page.number" :src="page.src" />
    </view>

    <view v-else-if="mode==='apply'" class="pad">
      <view class="intro"><text class="h3">{{event.title}}</text>
        <text v-if="game" class="sub">{{game.start.slice(0,16).replace('T',' ')}}　{{game.label}}</text>
        <text class="sub">{{team?'每队 '+event.size+' 人':'个人报名'}} · 免费</text>
      </view>
      <view v-if="record?.reason" class="warn">请补充　{{record.reason}}</view>
      <template v-if="!event.native&&!event.ended&&(id||(event.accepting&&game?.open))">
        <view v-if="team||event.regions.length||event.groups.length" class="card">
          <text class="h3">{{team?'队伍信息':'参赛信息'}}</text>
          <view v-if="team" class="field"><text>队名</text><input v-model="form.team" placeholder="请输入参赛队名" maxlength="24" data-testid="cup-team"/></view>
          <view v-if="event.regions.length" class="field"><text>参赛地区</text>
            <picker :range="event.regions" @change="form.region=event.regions[Number($event.detail.value)]">
              <view class="between"><text :class="{placeholder:!form.region}">{{form.region||'请选择地区'}}</text><LineIcon name="chevronDown" :size="16"/></view>
            </picker>
          </view>
          <text v-if="event.groups.length" class="group-label">参赛组别</text>
          <view v-if="event.groups.length" class="grid"><button v-for="g in event.groups" :key="g" :aria-pressed="g===form.group" :class="{on:g===form.group}" @click="form.group=g">{{g}}</button></view>
        </view>
        <view v-for="(player,i) in form.members" :key="i" class="card">
          <button class="consent" role="checkbox" :aria-checked="!!player.minor" @click="player.minor=!player.minor;form.guardianConfirmed=false">
            <view class="box" :class="{checked:player.minor}"><LineIcon v-if="player.minor" name="check" color="#fff" :size="16"/></view>未成年参赛者
          </button>
          <view class="between"><text class="h3">{{team?'队员 '+(i+1):'参赛者资料'}}</text>
            <button v-if="i>0&&players.length>1" class="link" @click="copySchool(i)">沿用首位队员学校或老师</button>
            <text v-else class="sub">请核对姓名</text>
          </view>
          <view v-for="f in players" :key="f.key" class="field"><text>{{f.label}}</text>
            <input v-model="player[f.key]" :maxlength="f.len" :placeholder="'请输入'+f.label" :data-testid="'player-'+i+'-'+f.key"/>
          </view>
          <view v-for="label in extra" :key="label" class="field"><text>{{label}}</text>
            <input v-model="player.extra[label]" maxlength="80" :placeholder="'请输入'+label"/>
          </view>
        </view>
        <view class="card">
          <button class="between strong" @click="open('rules')"><text>参赛须知</text><text class="link">阅读完整规则 ›</text></button>
          <text class="sub">{{event.notice}}</text>
          <button v-if="form.members.some(person=>person.minor)" class="consent" role="checkbox" :aria-checked="form.guardianConfirmed" @click="form.guardianConfirmed=!form.guardianConfirmed">
            <view class="box" :class="{checked:form.guardianConfirmed}"><LineIcon v-if="form.guardianConfirmed" name="check" color="#fff" :size="16"/></view>
            我是未成年参赛者的监护人或已取得监护人授权
          </button>
          <button class="consent" role="checkbox" :aria-checked="form.consent"  @click="form.consent=!form.consent">
            <view class="box" :class="{checked:form.consent}"><LineIcon v-if="form.consent" name="check" color="#fff" :size="16"/></view>
            已阅读并确认参赛须知，已获队员或监护人同意
          </button>
        </view>
        <view class="dock"><button class="primary" :disabled="pending" @click="signup">{{pending?'正在提交…':id?'重新提交审核':'提交报名'}}</button></view>
      </template>
      <view v-else class="warn">该场次已截止或名额不足，请返回查看其他场次。</view>
    </view>

    <view v-else-if="mode==='sample'||(mode==='record'&&record)" class="pad">
      <view v-if="mode==='sample'" class="card">
        <view class="between"><text class="h3">证书信息</text><button class="link" @click="Object.assign(trial,blankPlayer())">清空</button></view>
        <text class="strong">{{event.title}}</text>
        <text class="sub">试填仅供预览，信息不提交。请使用虚构资料。</text>
        <view v-for="f in players" :key="f.key" class="field">
          <text>{{f.label}}</text>
          <input v-model="trial[f.key]" :maxlength="f.len" :placeholder="'请输入'+f.label" :data-testid="'trial-'+f.key"/>
        </view>
        <text v-if="!currentCert" class="sub">填写完整后，自动生成{{event.awards[0]}}样张。</text>
      </view>
      <template v-else-if="record">
        <view class="card stage" :class="{'result-stage':record.status==='已发布'}">
          <view class="between">
            <text class="h3">{{record.kind==='team'?record.team:'个人获奖记录'}}</text>
            <text class="state">{{record.status}}</text>
          </view>
          <text class="sub">{{record.title}}</text>
          <view v-if="record.kind==='team'&&stage>=0" class="steps">
            <view v-for="(name,i) in steps" :key="name" :class="{done:i<=progress}">
              <view class="dot"><LineIcon v-if="i<=progress" name="check" :size="14" color="#fff"/><text v-else>{{i+1}}</text></view>{{name}}
            </view>
          </view>
          <text v-if="!record.certs.length" class="feedback">{{statusText}}</text>
          <text v-if="record.revokedNumber" class="warn">原证书 {{record.revokedNumber}} 已撤回</text>
          <view v-if="record.reason&&['待补充','已撤回','已签到'].includes(record.status)" class="warn">{{record.reason}}</view>
        </view>
        <view v-if="record.status==='待签到'" class="card ticket">
          <text class="h3">参赛凭证</text>
          <view class="time">{{record.sessionDate}}　{{record.slot}} 报到</view>
          <text class="strong">{{record.court}}</text>
          <text class="sub">{{event.place}}</text>
          <view class="dash"/>
          <image v-if="codeImage" :src="codeImage" mode="aspectFit" class="qr" alt="签到二维码"/>
          <text class="sub">签到码 · 仅限本次报名使用</text>
          <text class="code">{{record.code}}</text>
        </view>
        <view v-if="record.status==='已发布'" class="card">
          <view class="between"><text class="h3">{{record.kind==='team'?'比赛成绩':'获奖信息'}}</text><text class="award">{{record.award}}</text></view>
          <text v-if="record.score" class="score">{{record.score}}</text>
          <text v-if="record.published" class="sub">{{prettyTime(record.published)}} 发布</text>
        </view>
        <view v-if="record.certs.length>1" class="grid cert-tabs">
          <button v-for="(c,i) in record.certs" :key="c.number" :class="{on:chosen===i}" @click="chosen=i">{{c.name}}</button>
        </view>
      </template>
      <text v-if="artError" class="warn">{{artError}}</text>
      <view v-if="currentCert && image" class="card award-sheet">
        <view class="between"><text class="h3">电子证书</text><button class="link" @click="preview(image)">查看大图</button></view>
        <image :src="image" mode="widthFix" class="art" @click="preview(image)" alt="荣誉证书" />
        <text v-if="currentCert.number" class="sub">证书编号　{{currentCert.number}}</text>
        <view class="actions">
          <button class="ghost" @click="save('png')"><LineIcon name="image" :size="17"/> 保存图片</button>
          <button class="primary" @click="save('pdf')"><LineIcon name="download" :size="17" color="#fff"/> 下载 PDF</button>
        </view>
        <text class="caption">{{currentCert?.number?'电子证书':'试填样张，非正式证书'}}</text>
      </view>
      <template v-if="record">
        <view class="card">
          <view class="between"><text class="h3">参赛信息</text><text class="sub">{{record.region}} {{record.group}}</text></view>
          <text class="sub">{{record.title}}　{{record.sessionLabel}}</text>
          <view v-for="(m,i) in record.members" :key="i" class="info">
            <view class="between"><text class="strong">{{m.name}}</text><text v-if="record.attended && record.present" class="sub">{{record.present.includes(i)?'已签到':'未到场'}}</text></view>
            <text class="sub">{{[m.school,m.teacher?'指导老师 '+m.teacher:''].filter(Boolean).join(' · ')}}</text>
            <text v-for="(value,label) in m.extra" :key="label" class="sub">{{label}}　{{value}}</text>
          </view>
          <text v-if="record.attended" class="sub">{{record.court}}　{{prettyTime(record.attended)}} 签到</text>
          <text v-else class="sub">{{prettyTime(record.created)}} {{record.kind==='team'?'提交报名':'线下补录'}}</text>
        </view>
        <view v-if="['待补充','待审核','待签到'].includes(record.status)" class="dock">
          <button class="ghost" :disabled="pending" @click="withdraw">取消报名</button>
          <button v-if="record.status==='待补充'" class="primary" @click="open('apply',id)">补充资料</button>
          <button v-else class="primary" @click="open('rules')">查看参赛须知</button>
        </view>
      </template>
    </view>
    <view v-if="issue" class="form-error" role="alert">{{issue}}</view>
  </view>
</template>


<style scoped>
.contest-page{min-height:100vh;background:#f4f6fa;color:#182942;line-height:1.55;font-size:14px;overflow-wrap:anywhere;padding-bottom:calc(28px + env(safe-area-inset-bottom));box-sizing:border-box}
.contest-page button{display:flex;align-items:center;gap:6px;margin:0;padding:0;border:0;text-align:left;font-size:inherit;color:inherit;background:none;line-height:1.5;border-radius:0;overflow:visible}
.contest-page button::after{border:none}
.contest-page button:active{opacity:.74}
.contest-page button[disabled]{opacity:.6}
.pad{padding:13px 15px 8px}
.center{display:grid;justify-items:center;gap:16px;padding-top:90px}
.center .ghost{min-width:128px}
.contest-page .link{font-size:13px;color:#205dab;min-height:32px;white-space:nowrap}
.contest-page .primary,.contest-page .ghost{display:flex;justify-content:center;align-items:center;font-size:15px;font-weight:600;text-align:center;border-radius:24px;min-height:44px;padding:7px 12px;box-sizing:border-box}
.contest-page .primary{background:#fa6400;color:white;flex:1}
.contest-page .ghost{background:white;color:#223858;box-shadow:inset 0 0 0 1px #d7deeb;min-width:30%}
.poster{display:block;width:100%;height:56.26vw;background:#e4effe}
.head{padding:15px 18px 17px;background:white}
.line{display:flex;align-items:center;gap:9px;font-size:13px;color:#465a77;margin-top:6px}
.tags{display:flex;gap:7px;margin-bottom:8px}
.tags text{display:inline-block;color:#315ca0;background:#eef5ff;border-radius:4px;font-size:11px;padding:2px 7px}
.tags text:first-child{background:#edf0f5;color:#536581}
.h1,.h2,.h3,.strong,.sub,.caption,.story,.score,.feedback,.code{display:block}
.h1,.h2,.h3,.strong{font-weight:700;color:#182942;line-height:1.43}
.h1{font-size:21px}.h2{font-size:18px;margin:1px 0 13px}.h3{font-size:17px}.strong{font-size:15px}
.sub,.caption,.by{font-size:12px;color:#61718b;line-height:1.65;margin-top:4px}
.by,.caption{text-align:center}.by{padding:6px 0 38px;line-height:1.85}
.card{background:#fff;padding:15px 16px;border-radius:15px;margin:0 0 12px;box-shadow:0 2px 10px #12387806}
.card .row{display:flex;padding:14px 0;width:100%;gap:12px;align-items:center;color:#183150}
.card .row:last-child{padding-bottom:1px}
.card .row+.row,.info,.field+.field{border-top:1px solid #edf0f5}
.ico{display:flex;align-items:center;justify-content:center;width:40px;height:40px;flex:none;background:#ecf4ff;border-radius:12px}
.ico.gold{background:#fff3dc}.grow{flex:1;min-width:0}
.story{font-size:12px;color:#a5480b;margin-bottom:3px}
.row .sub{margin-top:3px}
.between,.contest-page .between{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box}
.contest-page .dock,.actions{display:flex;align-items:center;gap:12px}
.local-note{display:flex;align-items:center;gap:4px;font-size:13px;color:#506580}
.contest-page .dock{position:fixed;z-index:14;bottom:0;left:0;right:0;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:white;box-shadow:0 -5px 16px #2c48780b}
.pad:has(.dock){padding-bottom:68px}
.result-stage .steps{margin:14px -10px 0}
.result-stage+.card{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:12px 16px}
.result-stage+.card .between{grid-column:1/-1}
.accent,.contest-page .accent{color:#c55000;white-space:nowrap}
.guide{padding:14px 0 0;color:#485a72}
.guide text:first-child{margin-bottom:4px}
.art{display:block;width:100%}
.smallspace,.intro{padding:5px 1px 8px}.intro{margin-bottom:6px}
.field{min-height:52px;display:grid;grid-template-columns:82px minmax(0,1fr);align-items:center}
.field>text,.group-label{color:#283954;font-size:14px}
.field input,.field picker{min-width:0;font-size:15px;height:42px;line-height:42px}
.field :deep(.uni-input-placeholder),.placeholder{color:#8390a6;font-size:14px}
.group-label{display:block;margin-top:6px}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:8px 0 2px}
.grid button{background:#f4f6fa;text-align:center;justify-content:center;padding:8px 2px;border:1px solid transparent;border-radius:8px;min-width:0;font-size:13px;word-break:break-all}
.grid button.on{color:#b74200;border-color:#ff8533;background:#fff6ed;font-weight:600}
.cert-tabs button:not(.on){background:white;border-color:#dce3ee}
.card .consent{font-size:13px;gap:9px;min-height:44px;margin-top:8px}
.box{width:17px;height:17px;border:1px solid #bdcadb;display:flex;align-items:center;justify-content:center;border-radius:5px;flex:none}
.checked{background:#f60;border-color:#f60}
.warn,.form-error{margin:4px 0 13px;padding:12px;border-radius:8px;background:#fff3e6;color:#974800;font-size:13px}
.claim{font-size:18px;letter-spacing:2px;margin:20px 0 16px;background:#f4f7fb;border-radius:8px;height:48px;text-transform:uppercase;padding:0 12px}
.state{white-space:nowrap;color:#0a6b59;font-size:14px;font-weight:600}
.steps{display:flex;align-items:flex-start;justify-content:space-between;color:#6c7b96;margin:20px -10px 14px}
.steps>view{width:25%;text-align:center;position:relative;font-size:11px;line-height:1.5}
.steps>view+view:before{content:"";position:absolute;top:11px;width:calc(100% - 35px);height:1px;background:#d9e0ea;left:calc(-50% + 17px)}
.steps>view.done+view.done:before{background:#47ad8d}
.dot{width:23px;height:23px;border-radius:50%;background:#f0f3f8;margin:0 auto 6px;display:flex;align-items:center;justify-content:center}
.done{color:#047b61}.done .dot{background:#12977b}
.feedback{font-size:13px;color:#345780;background:#eff6ff;padding:10px 12px;border-radius:8px;margin-top:10px}
.ticket{text-align:center}.time{margin:12px 0 4px;color:#1751a1;font-weight:700;font-size:17px}
.dash{margin:16px -10px 4px;border-top:1px dashed #cfdae8}
.qr{height:140px;width:140px;margin:auto;display:block}
.code{font-size:26px;font-weight:700;letter-spacing:4px;user-select:all}
.info{margin:9px 0;padding-top:10px}.award{color:#a55b09;font-size:20px;font-weight:700}
.score{margin-top:5px}.cert-tabs{margin:0 0 12px}.art{margin:8px 0 10px}
.actions{margin:13px 0 8px}.actions button{flex:1}.actions .primary,.actions .ghost{padding:6px;font-size:14px}
.form-error{margin:0 16px 70px}
@media(max-width:350px){.card{padding:13px}.pad{padding-left:11px;padding-right:11px}.h1{font-size:19px}.contest-page .row{gap:8px}.field{grid-template-columns:70px minmax(0,1fr)}.h3{font-size:16px}}
</style>
