<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, Plus } from '@element-plus/icons-vue'
import PageSection from '@/core/ui/PageSection.vue'
import { http } from '@/core/http'
import { useDesk, endpoint, kinds, confirmAction, type City, type Resource, resourcePayload, duplicate } from './desk'

const {data,loading,failure,read,saving,write}=useDesk(async()=>{
 const resources=await http.get<Resource[]>(endpoint+'resources')
 const {cities}=await http.get<{cities:City[]}>('/api/v1/partners/home')
 return {resources,cities:cities.filter(c=>c.opened)}
})
const visible=ref(false)
const query=ref('')
const confirmed=ref(false)
const draft=ref(blank())
const all=ref(true)
const page=ref(1)
const items=computed(()=>(data.value?.resources||[]).filter(r=>(r.name+r.summary+r.kind+area(r)).toLowerCase().includes(query.value.trim().toLowerCase())))
function blank():Resource{return {id:'',name:'',summary:'',cityCode:'ALL',kind:'渠道合作',expires:'',proof:'',status:'草稿',version:0,updated:''}}
function area(r:Resource){return r.cityCode==='ALL'?'全国通用':r.cityName || r.cityCode}
function live(r:Resource){return ['已上架','已到期','城市已关闭'].includes(r.status)}
function edit(r?:Resource,copy=false){
 draft.value=r?copy?duplicate(r):{...r}:blank()
 all.value=draft.value.cityCode==='ALL'
 confirmed.value=false
 visible.value=true
}
async function change(r:Resource,status:string){
 if(!await confirmAction((status==='已删除'?'删除后将从资源列表移除。':'下架后客户版将隐藏该资源。')+'已有申请保留。',r.name))return
 await write('resources',{id:r.id,version:r.version,status},status)
}
async function save(publish:boolean){
 const r=draft.value
 if(!r.name.trim())return ElMessage.warning('请输入资源名称')
 if(!all.value&&(!r.cityCode||r.cityCode==='ALL'))return ElMessage.warning('请选择展示城市')
 if(publish){
  if(!r.summary.trim()||!r.proof.trim()||!r.expires||!confirmed.value)return ElMessage.warning('请补齐介绍、确认记录编号和有效期，并确认授权')
  if(!await confirmAction('上架后客户可在合作中心提交意向。由平台跟进，不自动向合作方传递资料。','确认上架至'+area(r)+'？'))return
 }
 if(await write('resources',resourcePayload(r,publish,confirmed.value),publish?'已上架':'草稿已保存'))visible.value=false
}
</script>

<template>
 <PageSection title="合作资源" description="客户版「我的 → 合作中心」展示已确认的资源。意向由平台统一跟进，未签约或待授权的内容仅留在草稿。">
  <template #actions>
   <el-button @click="$router.push('/partners/requests')">查看合作申请</el-button>
   <el-button :icon="Refresh" @click="read">刷新</el-button>
   <el-button :icon="Plus" type="primary" @click="edit()">新增资源</el-button>
  </template>
  <el-alert v-if="failure" :title="failure" type="error" :closable="false"/>
  <el-input v-model="query" @input="page=1" clearable placeholder="搜索名称、方向或城市" style="width:min(290px,100%);margin:6px 0 18px"/>
  <el-table v-loading="loading" :data="items.slice((page-1)*15,page*15)" empty-text="暂无匹配资源" row-key="id">
   <el-table-column label="合作资源" min-width="215"><template #default="{row}"><b>{{row.name}}</b><div class="meta">{{row.summary||'仅预留，待沟通'}}</div></template></el-table-column>
   <el-table-column prop="kind" label="合作方向" min-width="130"/>
   <el-table-column label="展示范围" min-width="120"><template #default="{row}">{{area(row as Resource)}}</template></el-table-column>
   <el-table-column label="状态" width="125"><template #default="{row}"><el-tag :type="row.status==='已上架'?'success':'info'">{{row.status}}</el-tag></template></el-table-column>
   <el-table-column label="展示有效期至" width="150"><template #default="{row}">{{row.expires||'—'}}</template></el-table-column>
   <el-table-column label="操作" width="265" fixed="right">
    <template #default="{row}">
     <el-button link type="primary" @click="edit(row as Resource)">{{live(row as Resource)?'查看':'编辑及上架'}}</el-button>
     <el-button link type="primary" @click="edit(row as Resource,true)">复制到城市</el-button>
     <el-button v-if="live(row as Resource)" link type="warning" @click="change(row as Resource,'已下架')">下架</el-button>
     <el-button v-else link type="danger" @click="change(row as Resource,'已删除')">删除</el-button>
    </template>
   </el-table-column>
  </el-table>
  <el-pagination v-if="items.length>15" v-model:current-page="page" :page-size="15" :total="items.length" layout="total, prev, pager, next"/>
  <el-drawer v-model="visible" :title="live(draft)?'资源详情':draft.id?'编辑合作资源':'新增合作资源'" size="min(540px,95vw)" :close-on-click-modal="!saving" :show-close="!saving" destroy-on-close>
   <el-form label-position="top" :disabled="live(draft)" @submit.prevent>
    <el-form-item label="资源名称" required><el-input v-model="draft.name" maxlength="40" placeholder="填写对外展示的名称"/></el-form-item>
    <el-form-item label="客户点击后申请的合作方向"><el-radio-group v-model="draft.kind"><el-radio-button v-for="item in kinds" :key="item" :value="item">{{item}}</el-radio-button></el-radio-group></el-form-item>
    <el-form-item label="展示范围">
     <el-radio-group v-model="all" @change="draft.cityCode=all?'ALL':''">
      <el-radio :value="true">全国通用</el-radio><el-radio :value="false">城市专属</el-radio>
     </el-radio-group>
     <el-select v-if="!all" v-model="draft.cityCode" filterable placeholder="选择已开通城市" style="width:100%">
      <el-option v-for="city in data?.cities" :key="city.code" :value="city.code" :label="city.name"/>
     </el-select>
    </el-form-item>
    <el-form-item label="资源介绍"><el-input v-model="draft.summary" type="textarea" :rows="3" maxlength="160" show-word-limit placeholder="说明资源特色与适合的合作对象"/></el-form-item>
    <el-form-item label="合作确认记录编号（仅平台可见）"><el-input v-model="draft.proof" maxlength="180" placeholder="上架前填入协议或授权记录编号"/></el-form-item>
    <el-form-item label="展示有效期至（北京时间，当天有效）">
     <el-date-picker v-model="draft.expires" type="date" value-format="YYYY-MM-DD" :clearable="false" placeholder="请选择日期"/>
    </el-form-item>
    <el-checkbox v-if="!live(draft)" v-model="confirmed">已确认合作，并核实展示内容、范围与有效期</el-checkbox>
    <p v-else class="meta">更改内容前请先下架。</p>
   </el-form>
   <template #footer>
    <el-button @click="visible=false">关闭</el-button>
    <template v-if="!live(draft)">
     <el-button :loading="saving" @click="save(false)">保存草稿</el-button>
     <el-button type="primary" :disabled="!confirmed" :loading="saving" @click="save(true)">上架</el-button>
    </template>
   </template>
  </el-drawer>
 </PageSection>
</template>
<style scoped>
.meta{font-size:13px;color:#687689;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
</style>
