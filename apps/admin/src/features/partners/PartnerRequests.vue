<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import PageSection from '@/core/ui/PageSection.vue'
import { formatDateTime } from '@/core/ui/format'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { useDesk, endpoint, kinds, confirmAction, type Queue, type Lead } from './desk'

const group=ref('全部')
const directions=ref('')
const query=ref('')
const keyword=ref('')
const current=ref<Lead>()
const visible=ref(false)
const options=['跟进中','待补充','初审通过','暂不合作']
const tabs=['全部','待跟进',...options]
const page=ref(1)
const {data,loading,failure,read,saving,write,active}=useDesk(()=>http.post<Queue>(endpoint+'requests/query',{
  page:page.value,group:group.value,kind:directions.value||'',query:keyword.value,
}))
const items=computed(()=>data.value?.items||[])
const total=computed(()=>data.value?.counts[group.value]||0)
function search(){
 keyword.value=query.value.trim()
 page.value=1
 void read()
}
const form=reactive({status:'跟进中',reply:'',note:''})
let seq=0
async function show(row:Lead){
 const id=++seq
 try{
  const detail=await http.get<Lead>(endpoint+'requests/'+row.id)
  if(id!==seq||!active())return
  current.value=detail
  Object.assign(form,{status:'跟进中',reply:'',note:''})
  visible.value=true
 }catch(e){ElMessage.error(errorMessage(e))}
}
watch(visible,on=>{if(!on){current.value=undefined;form.note=form.reply='';seq++}})
function done(row:Lead){return ['初审通过','暂不合作'].includes(row.status)}
async function submit(){
 const row=current.value
 if(!row||saving.value)return
 if(!form.reply.trim())return ElMessage.warning('请填写给申请人的反馈')
 if(['初审通过','暂不合作'].includes(form.status)&&!await confirmAction('保存后本次线上申请将结束，申请人可查看结果。确认继续？',form.status))return
 if(current.value===row && await write('follow',{id:row.id,version:row.version,...form},'已更新申请进度'))visible.value=false
}
</script>
<template>
 <PageSection title="合作申请" description="跟进客户版「我的 → 合作中心」提交的城市合伙人及商务合作意向。机构入驻请到入驻及身份审核办理。">
  <template #actions>
   <el-button @click="$router.push('/partners/resources')">管理合作资源</el-button>
   <el-button :icon="Refresh" @click="read">刷新</el-button>
  </template>
  <el-alert v-if="failure" :title="failure" type="error" :closable="false"/>
  <div class="filters">
   <el-input v-model="query" placeholder="城市、机构、联系人、手机号或资源" clearable style="width:min(300px,100%)" maxlength="80" @keyup.enter="search" @clear="search"/>
   <el-select v-model="directions" clearable placeholder="全部合作方向" style="width:175px" @change="search">
    <el-option v-for="k in ['城市合伙人',...kinds]" :key="k" :value="k"/>
   </el-select>
   <el-button type="primary" @click="search">查询</el-button>
  </div>
  <el-tabs v-model="group" @tab-change="search">
   <el-tab-pane v-for="tab in tabs" :key="tab" :name="tab" :label="tab+' '+(data?.counts[tab]||0)"/>
  </el-tabs>
  <el-table v-loading="loading" :data="items" empty-text="暂无匹配的合作申请" row-key="id">
   <el-table-column label="合作方向" min-width="150"><template #default="{row}"><b>{{row.kind}}</b><div class="meta">{{row.source}}</div></template></el-table-column>
   <el-table-column prop="cityName" label="意向城市" min-width="110"/>
   <el-table-column label="申请人" min-width="155"><template #default="{row}">{{row.contact}}<div class="meta">{{row.phone}}</div></template></el-table-column>
   <el-table-column label="机构或团队" min-width="152" show-overflow-tooltip><template #default="{row}">{{row.company||'—'}}</template></el-table-column>
   <el-table-column label="进度" min-width="100"><template #default="{row}"><el-tag :type="done(row as Lead)?'info':row.status==='跟进中'?'primary':'warning'">{{row.status==='提交申请'?'待跟进':row.status}}</el-tag></template></el-table-column>
   <el-table-column label="最近更新" width="175"><template #default="{row}">{{formatDateTime(row.updated)}}</template></el-table-column>
   <el-table-column label="操作" width="92" fixed="right"><template #default="{row}"><el-button link type="primary" @click="show(row as Lead)">{{done(row as Lead)?'查看记录':'跟进申请'}}</el-button></template></el-table-column>
  </el-table>
  <el-pagination v-if="total>15" @current-change="read" v-model:current-page="page" :page-size="15" :total="total" layout="total, prev, pager, next"/>
  <el-drawer v-model="visible" title="合作申请详情" size="min(560px, 95vw)" :close-on-click-modal="!saving" :show-close="!saving" destroy-on-close>
   <template v-if="current">
    <h3>{{current.kind}}　{{current.cityName}}</h3>
    <p>{{current.contact}}　{{current.phone}}　{{current.company}}</p>
    <p v-if="current.source">来源　{{current.source}}</p>
    <p class="box">{{current.intro}}</p>
    <el-form v-if="!done(current)" label-position="top" @submit.prevent>
     <el-form-item label="跟进结果">
      <el-radio-group v-model="form.status"><el-radio-button v-for="v in options" :key="v" :value="v">{{v}}</el-radio-button></el-radio-group>
     </el-form-item>
     <p v-if="form.status==='初审通过'" class="meta">初审后另行洽谈签约。不会开通城市、业务权限或独家权益。</p>
     <el-form-item label="给申请人的反馈" required>
      <el-input v-model="form.reply" type="textarea" :rows="3" maxlength="300" show-word-limit :placeholder="form.status==='待补充'?'请写清楚需要补充的内容':'申请人可在「我的申请」查看'"/>
     </el-form-item>
     <el-form-item label="内部记录（仅平台运营可见）">
      <el-input v-model="form.note" type="textarea" :rows="2" maxlength="300" show-word-limit placeholder="记录沟通情况、后续安排等"/>
     </el-form-item>
    </el-form>
    <h3>跟进记录</h3>
    <el-timeline>
     <el-timeline-item v-for="step in current.history" :key="step.version" :timestamp="formatDateTime(step.updated)" placement="top">
      <b>{{step.status}}</b>　{{['提交申请','已补充'].includes(step.status)?current.contact:step.actor}}
      <p>{{step.reply}}</p>
      <p v-if="step.note" class="box">内部记录　{{step.note}}</p>
     </el-timeline-item>
    </el-timeline>
   </template>
   <template #footer>
    <el-button :disabled="saving" @click="visible=false">关闭</el-button>
    <el-button v-if="current&&!done(current)" type="primary" :loading="saving" @click="submit">保存跟进</el-button>
   </template>
  </el-drawer>
 </PageSection>
</template>
<style scoped>
.filters{display:flex;gap:12px;flex-wrap:wrap;margin:8px 0 15px}
.meta{font-size:13px;color:#687689}
h3{font-size:16px;margin:6px 0 15px}
p{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;margin:6px 0 14px}
.box{padding:12px;background:#f4f7fb;border-radius:6px}
</style>
