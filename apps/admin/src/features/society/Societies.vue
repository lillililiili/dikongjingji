<script setup lang="ts">
import {computed,ref} from 'vue'
import {ElMessage} from 'element-plus'
import {Plus,Refresh,Search,ArrowUp,ArrowDown,OfficeBuilding,User} from '@element-plus/icons-vue'
import PageSection from '@/core/ui/PageSection.vue'
import {useDesk,confirmAction} from './desk'
import SocietyImage from './SocietyImage.vue'
import {kinds,person,preview,region,matches,publicCount,type Kind,type ManagedSociety as Society,type ManagedEntry as Member} from './society'

const {data,loading,failure,read,saving,write,query,province,status,page,limit}=useDesk()
const all=computed(()=>data.value?.items||[])
const filtered=computed(()=>!!(query.value.trim()||province.value||status.value))
const rows=all
const provinces=computed(()=>[...new Set(data.value?.cities.map(c=>c.province))])
const reset=()=>{query.value='';province.value='';status.value=''}
const profileOpen=ref(false), rosterOpen=ref(false),entryOpen=ref(false),uploading=ref(false)
const selectedId=ref(''), term=ref(''),active=ref<Kind>(kinds[0])
const current=computed(()=>all.value.find(s=>s.id===selectedId.value))
const people=computed(()=>person(active.value))
const roster=(kind:Kind)=>current.value?.members.filter(m=>m.kind===kind)||[]
const entries=computed(()=>roster(active.value).filter(m=>matches(m,term.value)))
const draft=ref(blank())
const cities=computed(()=>data.value?.cities.filter(c=>c.province===draft.value.province)||[])
function blank(){
 return {societyId:'',version:0,name:'',intro:'',province:'',cityCode:'',contact:'',logo:'',published:false}
}
function edit(item?:Society){
 const d=blank()
 if(item){
  const {id,version,name,intro,province,cityCode,contact,logo,published}=item
  Object.assign(d,{societyId:id,version,name,intro,province,cityCode,contact,logo,published})
 }
 draft.value=d;profileOpen.value=true
}
async function save(){
 const d=draft.value
 if(!d.name.trim()||!d.province||!d.intro.trim()){ElMessage.warning('请填写学会名称、所属地区和简介');return}
 if(await write('save',d,d.published?'学会资料已展示':'已保存，客户版暂不展示')){
   profileOpen.value=false
   if(!d.societyId)reset()
 }
}
const key=(s:Society)=>({societyId:s.id,version:s.version})
async function publish(s:Society){
 const question=s.published?'隐藏后，客户版将看不到该学会和全部名单，资料会保留。':'客户版将展示学会资料和 '+publicCount(s)+' 条已设为公示的名单。'
 if(await confirmAction(question,(s.published?'隐藏':'展示')+'「'+s.name+'」？'))
   await write('publish',{...key(s),published:!s.published},s.published?'学会已隐藏':'学会已展示')
}
async function move(s:Society|undefined,step:number,m?:Member){
 if(!s)return
 await write('move',{...key(s),step,memberId:m?.id,kind:m?.kind},'顺序已更新')
}
function manage(s:Society){
 selectedId.value=s.id;term.value=query.value.trim()
 const hit=term.value&&s.members.find(m=>matches(m,term.value))
 if(!hit)term.value=''
 active.value=hit?hit.kind:kinds[0]
 rosterOpen.value=true
}
function fresh(kind:Kind):Member{
 return {id:'',kind,name:'',role:'',logo:'',org:'',intro:'',consent:false,visible:true}
}
const entry=ref(fresh(active.value)),entryVersion=ref(0)
const entryName=active
function change(m?:Member){
 entry.value=m?{...m,consent:false}:fresh(active.value)
 entryVersion.value=current.value?.version||0
 entryOpen.value=true
}
async function saveEntry(){
 const s=current.value,m=entry.value
 if(!s)return
 if(!m.name.trim()){ElMessage.warning(people.value?'请填写姓名':'请填写单位名称');return}
 if(m.kind==='学会领导'&&!m.role.trim()){ElMessage.warning('请填写职务');return}
 if(m.visible&&people.value&&!m.consent){ElMessage.warning('公示前请确认已获本人授权');return}
 if(await write('member',{...m,societyId:s.id,version:entryVersion.value},'名单已保存')){
   entryOpen.value=false;term.value=''
 }
}
async function toggle(m:Member){
 const s=current.value
 if(!s)return
 if(!m.visible&&people.value){change({...m,visible:true});return}
 if(!await confirmAction(m.visible?'客户版将不再展示该条信息，后台保留记录。':'学会展示时，客户可以查看该单位资料。',(m.visible?'隐藏':'公示')+'「'+m.name+'」？'))return
 await write('member',{...key(s),...m,visible:!m.visible,consent:false},m.visible?'已隐藏':'已设为公示')
}
async function remove(m:Member){
 const s=current.value
 if(!s||!await confirmAction('仅移除本学会的这条资料，移除后无法恢复。','移除「'+m.name+'」？'))return
 await write('remove',{...key(s),memberId:m.id,kind:m.kind},'已移除')
}
</script>

<template>
 <PageSection title="学会管理" description="客户版首页 → 推荐 → 会员服务。学会按全国地区收录，同城优先展示。">
  <template #actions>
   <el-button :icon="Refresh" :loading="loading" @click="read">刷新</el-button>
   <el-button :icon="Plus" type="primary" @click="edit()">新增学会</el-button>
  </template>
  <el-alert v-if="failure" type="error" :title="failure" :closable="false"/>
  <div class="filters" data-testid="society-filters">
   <el-input v-model="query" maxlength="60" clearable :prefix-icon="Search" style="width:264px" placeholder="搜索学会、单位或姓名"/>
   <el-select v-model="province" filterable clearable placeholder="全部省份" style="width:156px">
    <el-option v-for="opt in provinces" :key="opt" :label="opt" :value="opt"/>
   </el-select>
   <el-select v-model="status" clearable placeholder="全部状态" style="width:130px">
    <el-option v-for="opt in ['已展示','已隐藏']" :key="opt" :label="opt" :value="opt"/>
   </el-select>
   <el-button @click="reset">重置</el-button>
   <span class="count">共 {{data?.total||0}} 家学会</span>
  </div>
  <el-table :data="rows" v-loading="loading" row-key="id" empty-text="暂无匹配的学会">
   <el-table-column label="学会名称" min-width="252">
    <template #default="{row}">
     <div class="identity">
      <img v-if="row.logo" :src="preview(row.logo)" alt="" class="logo"/>
      <div v-else class="mark"><el-icon :size="20"><OfficeBuilding/></el-icon></div>
      <div>
       <b>{{row.name}}</b>
       <div class="sub">{{row.cityCode?'市级学会':'省级学会'}}</div>
      </div>
     </div>
    </template>
   </el-table-column>
   <el-table-column label="所属地区" min-width="150">
    <template #default="{row}">{{region(row as Society)}}</template>
   </el-table-column>
   <el-table-column label="公示 / 名单总数" min-width="125" align="center">
    <template #default="{row}">{{row.published?publicCount(row as Society):0}} / {{row.members.length}}</template>
   </el-table-column>
   <el-table-column label="客户版" width="106">
    <template #default="{row}"><el-tag :type="row.published?'success':'info'" size="small">{{row.published?'已展示':'已隐藏'}}</el-tag></template>
   </el-table-column>
   <el-table-column width="100" align="center">
    <template #header><el-tooltip content="未筛选时可上下移动，同城优先，其余按此顺序展示。"><span>展示顺序</span></el-tooltip></template>
    <template #default="{row,$index}">
     <el-button link aria-label="上移学会" :icon="ArrowUp" :disabled="filtered||(page===1 && !$index)||saving" @click="move(row as Society,-1)"/>
     <el-button link aria-label="下移学会" :icon="ArrowDown" :disabled="filtered||((page-1)*limit+$index+1)>=(data?.total||0)||saving" @click="move(row as Society,1)"/>
    </template>
   </el-table-column>
   <el-table-column label="操作" width="228" fixed="right">
    <template #default="{row}">
     <el-button link type="primary" @click="manage(row as Society)">名单管理</el-button>
     <el-button link type="primary" @click="edit(row as Society)">编辑资料</el-button>
     <el-button link :type="row.published?'warning':'primary'" :disabled="saving" @click="publish(row as Society)">{{row.published?'隐藏':'展示'}}</el-button>
    </template>
   </el-table-column>
  </el-table>
  <el-pagination v-if="(data?.total||0)>limit" v-model:current-page="page" :total="data?.total" :page-size="limit" layout="prev,pager,next" style="margin-top:16px"/>
  <el-drawer v-model="profileOpen" :title="draft.societyId?'编辑学会资料':'新增学会'" size="min(560px,96vw)" :close-on-click-modal="false" :show-close="!uploading" :close-on-press-escape="!uploading" destroy-on-close>
   <el-form label-position="top" @submit.prevent>
    <el-form-item label="学会名称" required><el-input v-model="draft.name" maxlength="60" show-word-limit placeholder="填写学会全称"/></el-form-item>
    <el-form-item label="所属地区" required>
     <div class="regions">
      <el-select v-model="draft.province" placeholder="请选择省份" filterable @change="draft.cityCode=''">
       <el-option v-for="opt in provinces" :key="opt" :label="opt" :value="opt"/>
      </el-select>
      <el-select v-model="draft.cityCode" :disabled="!draft.province" placeholder="省级学会可留空" filterable clearable @clear="draft.cityCode=''">
       <el-option v-for="opt in cities" :key="opt.code" :label="opt.name" :value="opt.code"/>
      </el-select>
     </div>
     <div class="sub">只选省份按省级展示，选择城市按市级展示。可选尚未开通服务的城市。</div>
    </el-form-item>
    <el-form-item label="学会标识"><SocietyImage label="标识" v-model="draft.logo" @busy="uploading=$event"/></el-form-item>
    <el-form-item label="学会简介" required>
     <el-input v-model="draft.intro" type="textarea" :rows="4" maxlength="500" show-word-limit placeholder="介绍学会的业务方向、服务对象等"/>
    </el-form-item>
    <el-form-item label="对外联络">
     <el-input v-model="draft.contact" maxlength="90" placeholder="秘书处、办公电话或公共邮箱（选填）"/>
    </el-form-item>
    <el-form-item label="客户版展示">
     <el-switch v-model="draft.published" active-text="展示" inactive-text="隐藏"/>
     <div class="sub full">{{draft.published?'保存后展示学会资料和已设为公示的名单。':'保存后仅后台可见，可在「名单管理」中继续补充。'}}</div>
    </el-form-item>
   </el-form>
   <template #footer>
    <el-button :disabled="uploading" @click="profileOpen=false">取消</el-button>
    <el-button type="primary" :disabled="uploading" :loading="saving" @click="save">保存学会</el-button>
   </template>
  </el-drawer>
  <el-drawer v-model="rosterOpen" title="名单管理" size="min(880px,98vw)" destroy-on-close>
   <template v-if="current">
    <div class="overview">
     <div class="heading">{{current.name}}</div>
     <div class="sub">{{region(current)}} · {{current.published?'客户版已展示，名单修改会同步生效':'学会已隐藏，名单暂不对外显示'}}</div>
    </div>
    <el-tabs v-model="active" @tab-change="term=''">
     <el-tab-pane v-for="k in kinds" :key="k" :name="k" :label="k+' '+roster(k).length"/>
    </el-tabs>
    <div class="tools">
     <el-input v-model="term" clearable style="width:255px" :prefix-icon="Search" :placeholder="people?'搜索姓名、职务或所属单位':'搜索单位名称'"/>
     <el-button type="primary" :icon="Plus" @click="change()">添加{{entryName}}</el-button>
    </div>
    <el-table :data="entries" v-loading="loading" row-key="id" :empty-text="term?'没有匹配的记录':'暂无'+active">
     <el-table-column :label="people?'姓名 / 所属单位':'单位名称 / 简介'" min-width="218">
      <template #default="{row}">
       <div class="identity">
        <img v-if="row.logo" :src="preview(row.logo)" alt="" class="logo"/>
        <div v-else class="mark"><el-icon :size="18"><User v-if="people"/><OfficeBuilding v-else/></el-icon></div>
        <div class="member-copy">
         <b>{{row.name}}</b>
         <div v-if="row.org||row.intro" class="sub truncate" :title="row.org||row.intro">{{row.org||row.intro}}</div>
        </div>
       </div>
      </template>
     </el-table-column>
     <el-table-column v-if="active==='学会领导'" label="职务" prop="role" width="100"/>
     <el-table-column label="公示设置" width="92">
      <template #default="{row}"><el-tag size="small" :type="row.visible?'success':'info'">{{row.visible?'公示':'隐藏'}}</el-tag></template>
     </el-table-column>
     <el-table-column label="顺序" width="90" align="center">
      <template #default="{row,$index}">
       <el-button link aria-label="上移名单" :icon="ArrowUp" :disabled="!!term.trim()||!$index||saving" @click="move(current,-1,row as Member)"/>
       <el-button link aria-label="下移名单" :icon="ArrowDown" :disabled="!!term.trim()||$index===entries.length-1||saving" @click="move(current,1,row as Member)"/>
      </template>
     </el-table-column>
     <el-table-column label="操作" width="164" fixed="right">
      <template #default="{row}">
       <el-button link type="primary" @click="change(row as Member)">编辑</el-button>
       <el-button link :type="row.visible?'warning':'primary'" :disabled="saving" @click="toggle(row as Member)">{{row.visible?'隐藏':'公示'}}</el-button>
       <el-button link type="danger" :disabled="saving" @click="remove(row as Member)">移除</el-button>
      </template>
     </el-table-column>
    </el-table>
    <p class="sub">每类名单可单独排序。未公示的条目和没有公示内容的分类，在客户版自动隐藏。</p>
   </template>
  </el-drawer>
  <el-dialog v-model="entryOpen" :title="(entry.id?'编辑':'添加')+entryName" width="min(508px,94vw)" destroy-on-close align-center :close-on-click-modal="false" :show-close="!uploading" :close-on-press-escape="!uploading">
   <div class="owner">{{current?.name}}</div>
   <el-form label-position="top" @submit.prevent>
    <el-form-item :label="people?'姓名':'单位名称'" required>
     <el-input v-model="entry.name" :maxlength="people?30:60" :placeholder="people?'填写公示姓名':'填写单位全称'"/>
    </el-form-item>
    <el-form-item v-if="active==='学会领导'" label="职务" required>
     <el-input v-model="entry.role" maxlength="18" placeholder="如会长、副会长、秘书长"/>
    </el-form-item>
    <el-form-item v-if="people" label="所属单位"><el-input v-model="entry.org" maxlength="70" placeholder="填写公开的单位名称（选填）"/></el-form-item>
    <el-form-item v-else label="单位简介">
     <el-input v-model="entry.intro" type="textarea" :rows="3" maxlength="200" show-word-limit placeholder="介绍单位的主要业务（选填）"/>
    </el-form-item>
    <el-form-item :label="people?'头像':'单位标识'">
     <SocietyImage v-model="entry.logo" :label="people?'头像':'标识'" @busy="uploading=$event"/>
    </el-form-item>
    <el-form-item label="公示设置">
     <el-radio-group v-model="entry.visible">
      <el-radio :value="true">公示</el-radio><el-radio :value="false">仅后台可见</el-radio>
     </el-radio-group>
     <div v-if="people&&entry.visible" class="full"><el-checkbox v-model="entry.consent">已获得本人授权，可公示上述资料</el-checkbox></div>
    </el-form-item>
   </el-form>
   <template #footer>
    <el-button :disabled="uploading" @click="entryOpen=false">取消</el-button>
    <el-button type="primary" :loading="saving" :disabled="uploading||(people&&entry.visible&&!entry.consent)" @click="saveEntry">保存名单</el-button>
   </template>
  </el-dialog>
 </PageSection>
</template>
<style scoped>
.filters,.tools,.identity,.regions{display:flex;align-items:center;gap:12px}
.filters{margin-bottom:16px;flex-wrap:wrap}
.count,.sub,.owner{font-size:13px;font-weight:400;color:#75859b;line-height:1.6;overflow-wrap:anywhere}
.count{margin-left:auto}
.sub{margin-top:4px}
.full,.regions{width:100%}
.identity{gap:10px;padding:3px 0}
.identity b{display:block;line-height:1.5;font-weight:600;color:#162847;overflow-wrap:anywhere}
.mark,.logo{flex:none;width:38px;height:38px;object-fit:contain;border-radius:8px}
.mark{display:grid;place-items:center;background:#edf4ff;color:#3469bf}
.overview{border-bottom:1px solid #e6eefa;padding-bottom:17px;margin-bottom:6px}
.heading{font-weight:650;font-size:18px;line-height:1.5;color:#122d50;overflow-wrap:anywhere}
.tools{justify-content:space-between;margin:5px 0 17px}
.member-copy{min-width:0}
.truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.owner{margin-bottom:14px}
p.sub{margin:15px 0}
</style>
