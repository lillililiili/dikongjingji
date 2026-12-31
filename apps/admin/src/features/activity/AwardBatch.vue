<script setup lang="ts">
import { newRequestUuid as requestId } from '@/core/http/request-id'
import {ref,computed} from 'vue'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { blankPlayer,printFields,type Entry,type Cup,type Player } from '../../../../shared/contest'
const props=defineProps<{event:Cup}>()
const emit=defineEmits<{changed:[]}>()
const verified=ref(false)
const dialog=ref(false),err=ref(''),working=ref(false),batch=ref(''),done=ref<Entry[]>([])
const rows=ref<(Player&{award:string})[]>([])
const uploadedHeaders=ref<string[]>([])
const fields=computed(()=>printFields(props.event))
const titles=computed(()=>[...fields.value.map(f=>f.label),'奖项'])
function open(){
  verified.value=false;err.value='';done.value=[];rows.value=[];dialog.value=true
}
async function read(e:Event){
 const input=e.target as HTMLInputElement, file=input.files?.[0];input.value=''
 if(!file)return
 verified.value=false;working.value=true;rows.value=[];err.value=''
 try{
   const [headers,...data]=await (await import('./award-book')).readBook(file)
   if(!headers||headers.length!==titles.value.length||!titles.value.every(v=>headers.includes(v)))throw Error('表头不匹配，请下载本场赛事的模板')
   if(!data.length)throw Error('请先填入获奖名单')
   uploadedHeaders.value=headers
   const seen=new Set<string>()
   rows.value=data.map((r,i)=>{
     if(r.length>headers.length)throw Error('第 '+(i+2)+' 行有多余的列')
     const card={...blankPlayer(),award:r[headers.indexOf('奖项')]||''}
     for(const f of fields.value){
       const text=r[headers.indexOf(f.label)]
       if(!text||text.length>f.len)throw Error('第 '+(i+2)+' 行，请核对'+f.label)
       card[f.key]=text
     }
     if(!props.event.awards.includes(card.award))throw Error('第 '+(i+2)+' 行的奖项不属于本赛事')
     const key=JSON.stringify(card)
     if(seen.has(key))throw Error('第 '+(i+2)+' 行重复，请去重')
     seen.add(key)
     return card
   })
   batch.value=requestId()
 }catch(ex){err.value=(ex as Error).message}finally{working.value=false}
}
async function send(){
 if(working.value||done.value.length||!rows.value.length)return
 working.value=true;err.value=''
 try{
   const res=await http.post<{items:Entry[]}>('/api/v1/ops/contests/batch',{activityId:props.event.id,revision:props.event.version,verified:verified.value,headers:uploadedHeaders.value,rows:rows.value,requestId:batch.value})
   done.value=res.items;emit('changed')
 }catch(e){err.value=errorMessage(e)}finally{working.value=false}
}
async function download(){
 working.value=true;err.value=''
 try{
   const book=await import('./award-book')
   if(done.value.length){
     for(const row of done.value){
       const number=row.certs[0]?.number
       if(!number)throw Error('证书已撤回')
       const result=await http.post<{claim?:string}>('/api/v1/ops/contests/export',{number})
       row.claim=result.claim
     }
     await book.exportBatch(props.event,done.value)
   }
   else await book.exportBook([titles.value],props.event.title+'-获奖名单模板')
 }catch{err.value='文件生成失败，请重试'}finally{working.value=false}
}
</script>
<template>
<el-button :disabled="event.status!=='PUBLISHED'" @click="open">批量出证</el-button>
<el-dialog v-model="dialog" title="批量出证" width="min(720px, 95vw)" append-to-body :close-on-click-modal="false" :show-close="!working" :close-on-press-escape="!working">
  <b>{{event.title}}</b>
  <template v-if="!done.length">
    <p>请下载本赛事的 Excel 模板，每人一行，最多 200 人。奖项可填{{event.awards.join('、')}}。</p>
    <el-button plain @click="download" :disabled="working">下载 Excel 模板</el-button>
    <label class="excel">选择获奖名单<input type="file" accept=".xlsx" :disabled="working" @change="read"></label>
    <p v-if="rows.length">已读取 {{rows.length}} 人。核对后一次生成，重复或错误记录会阻止整批提交。</p>
    <el-checkbox v-if="rows.length" v-model="verified">已逐人核实现场签到、获奖记录与发证授权</el-checkbox>
    <el-table v-if="rows.length" :data="rows" max-height="320" border>
      <el-table-column type="index" width="50"/>
      <el-table-column v-for="f in fields" :key="f.key" :prop="f.key" :label="f.label"/>
      <el-table-column prop="award" label="奖项"/>
    </el-table>
  </template>
  <template v-else>
    <p>已生成 {{done.length}} 张证书。请妥善保管领取码，逐人发送。</p>
    <el-table :data="done" max-height="320">
      <el-table-column label="姓名" prop="members.0.name"/><el-table-column label="奖项" prop="award"/><el-table-column label="领取码" prop="claim"/>
    </el-table>
  </template>
  <el-alert v-if="err" :title="err" type="error" :closable="false" style="margin-top:12px"/>
  <template #footer><el-button :disabled="working" @click="dialog=false">关闭</el-button>
    <el-button v-if="done.length" type="primary" :loading="working" @click="download">下载 PDF 和领取码</el-button>
    <el-button v-else type="primary" :loading="working" :disabled="!rows.length||!verified" @click="send">确认生成 {{rows.length}} 张证书</el-button>
  </template>
</el-dialog>
</template>
<style scoped>
.excel {display:inline-block;cursor:pointer;color:#1461ca;margin-left:14px}.excel input{opacity:0;position:absolute;width:1px;height:1px}
p{line-height:1.65;color:#526787}
</style>
