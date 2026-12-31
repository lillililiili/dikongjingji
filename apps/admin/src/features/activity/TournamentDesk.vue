<script setup lang="ts">
import { newRequestUuid as requestId } from '@/core/http/request-id'
import { computed, onMounted, onBeforeUnmount, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Search, Tickets, Download } from '@element-plus/icons-vue'
import AwardBatch from './AwardBatch.vue'
import { useArtwork } from './artwork'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { blankPlayer, dateLabel, printFields, printing, prettyTime,
  type Certificate, type Desk, type Entry } from '../../../../shared/contest'

const props=defineProps<{activityId:string}>()
const emit=defineEmits<{changed:[]}>()
const base='/api/v1/ops/contests/'
const data=ref<Desk>(), event=computed(()=>data.value?.event)
const loading=ref(false), saving=ref(false), error=ref(''), issue=ref('')
const query=ref(''), tab=ref('全部'), group=ref(''), page=ref(1)
const selected=ref<Entry>(), show=ref(false), index=ref(0)
const form=reactive({...blankPlayer(), award:'', slot:'08:30', court:'', code:'', present:[] as number[],
  score:'', reason:'', qualified:false, requestId:''})
const op=ref('')
const titles:Record<string,string>={quick:'快速出证',approve:'审核与安排场次',return:'退回补充',check:'现场签到',publish:'录入成绩与奖项',view:'参赛记录',cert:'电子证书',revoke:'撤回发布'}
const primary:Record<string,string>={quick:'生成电子证书',approve:'通过并发送凭证',return:'确认退回',check:'确认签到',publish:'发布成绩并发证',revoke:'确认撤回'}
const list=computed(()=>data.value?.items||[])
const filtered=computed(()=>list.value.filter(r=>(!group.value||r.group===group.value)&&
  [r.team,r.region,...r.members.flatMap(m=>[m.name,m.school,m.teacher]),...r.certs.map(c=>c.number)]
   .join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
const tabs=computed(()=>['全部','待审核','待补充','待签到','已签到','已发布','已取消','已撤回'].map(name=>({
  name,total:filtered.value.filter(r=>name==='全部'||r.status===name).length
})))
const filteredRows=computed(()=>filtered.value.filter(r=>tab.value==='全部'||tab.value===r.status))
const rows=computed(()=>filteredRows.value.slice((page.value-1)*10,page.value*10))
const activeCert=computed<Certificate|undefined>(()=>{
  if(op.value==='cert')return selected.value?.certs[index.value]
  if(op.value==='quick'&&event.value&&printFields(event.value).every(f=>form[f.key].trim()))return {...blankPlayer(),name:form.name,school:form.school,teacher:form.teacher,award:form.award,number:''}
  if(op.value==='publish'&&event.value?.certEnabled&&form.award&&form.award!=='未获奖'&&selected.value){
    const r=selected.value
    const id=r.present?.[index.value]
    const player=id===undefined ? undefined : r.members[id]
    if(player)return {...player,award:form.award,number:''}
  }
})
const {image:artwork,save:saveImage,error:artError}=useArtwork(()=>event.value&&printing(event.value,selected.value),()=>activeCert.value)
async function saveCert(ext:'pdf'|'png'){
  const number=activeCert.value?.number
  if(!number)return
  try{
    await http.post(base+'export',{number})
    if(activeCert.value?.number===number)saveImage(ext)
  }catch(e){issue.value=errorMessage(e);await reload()}
}
async function changed(){emit('changed');await reload()}
const action=(r:Entry)=>({待审核:'审核报名',待签到:'签到核销',已签到:'录入成绩',已发布:r.certs.length?'查看证书':'查看成绩'} as Record<string,string>)[r.status]||'查看详情'
const iconType=(s:string)=>s==='已发布'?'success':s==='待审核'||s==='待补充'?'warning':s==='已签到'||s==='待签到'?'primary':'info'
let seq=0
async function reload(){
  const n=++seq
  loading.value=true; error.value=''
  try{
    const d=await http.get<Desk>(base+'desk',{activityId:props.activityId})
    if(seq!==n)return
    data.value=d
    page.value=Math.min(page.value,Math.max(1,Math.ceil(filteredRows.value.length/10)))
    if(show.value&&selected.value && d.items.find(i=>i.id===selected.value?.id)?.version!==selected.value.version){
      show.value=false;ElMessage.info('记录已更新，请重新打开')
    }
  }catch(e){if(seq===n)error.value=errorMessage(e)}
  finally{if(seq===n)loading.value=false}
}
onMounted(() => { void reload() })
onBeforeUnmount(() => { seq++ })
function open(kind:string,r?:Entry){
  selected.value=r; op.value=kind; issue.value=''; index.value=0
  Object.assign(form,blankPlayer(),{award:kind==='quick'?(event.value?.awards[0]||''):'',slot:event.value?.sessions.find(s=>s.id===r?.sessionId)?.at||'08:30',court:r?.court||'',
    code:'',present:[],score:'',qualified:false,reason:'',requestId:requestId()})
  show.value=true
}
function inspect(r:Entry){
  const mode:Record<string,string>={'待审核':'approve','待签到':'check','已签到':'publish','已发布':r.certs.length?'cert':'view'}
  open(mode[r.status]||'view',r)
}
async function submit(){
  if(saving.value)return
  const mode=op.value, r=selected.value
  const id=r?{id:r.id,version:r.version}:{}
  issue.value=''
  if(mode==='quick'&&!form.qualified){issue.value='请核实实际到场与获奖名单';return}
  if(mode==='quick'&&!activeCert.value){issue.value='请补全出证资料';return}
  if(mode==='approve'&&(!form.court.trim()||!form.slot||!form.qualified)){issue.value='请核对参赛资格，填写报到时间及场次';return}
  if(mode==='check'&&(!form.present.length||!/^\d{8}$/.test(form.code))){issue.value='请选中到场队员并填写 8 位签到码';return}
  if(mode==='publish'){
    if(!form.score.trim()||!form.award){issue.value='请填写成绩并选择奖项';return}
    const count=r!.present!.length
    const notice=(form.award==='未获奖'||!event.value?.certEnabled)?'仅公布成绩，不生成证书。':'将为 '+count+' 名到场队员分别生成“'+form.award+'”电子证书。'
    if(!await ElMessageBox.confirm(r!.team+' · '+form.score+'。'+notice,'确认发布成绩',{confirmButtonText:'确认发布',cancelButtonText:'再核对一下'}).then(()=>true,()=>false))return
  }
  if(['return','revoke'].includes(mode)&&!form.reason.trim()){issue.value='请填写原因';return}
  saving.value=true
  try{
    const row=await http.post<Entry>(base+mode,{...id,...form,activityId:props.activityId,sessionId:r?.sessionId,revision:event.value?.version,verified:form.qualified,present:[...form.present].sort((a,b)=>a-b)})
    const success:Record<string,string>={approve:'已通过，客户可查看参赛凭证',return:'已退回，等待补充',check:'签到成功，可录入成绩',publish:'成绩已发布',quick:'电子证书已生成',revoke:'已撤回'}
    ElMessage.success(success[mode])
    if(['publish','quick'].includes(mode)&&row.certs.length)open('cert',row)
    else show.value=false
    if(mode==='quick'){tab.value='全部';group.value='';query.value='';page.value=1}
    await changed()
  }catch(e){issue.value=errorMessage(e)}
  finally{saving.value=false}
}
async function copy(key:string){
  try{await navigator.clipboard.writeText(key);ElMessage.success('领取码已复制')}catch{ElMessage.info('请选中领取码复制')}
}
</script>

<template>
  <section class="contest-manager" v-loading="loading">
    <div class="cup-between">
      <strong>报名、签到与成绩</strong>
      <div class="cup-actions">
        <el-button :icon="Refresh" @click="reload">刷新</el-button>
        <template v-if="event?.certEnabled&&event.canIssue">
          <AwardBatch :event="event" @changed="changed"/>
          <el-button type="primary" :disabled="event.status!=='PUBLISHED'" :icon="Tickets" @click="open('quick')">快速出证</el-button>
        </template>
      </div>
    </div>
    <el-alert v-if="error" type="error" :closable="false" :title="error"><el-button @click="reload">重新加载</el-button></el-alert>
    <section v-if="event" class="cup-desk">
      <div class="cup-caption">
        <span>{{event.status==='DRAFT'?'草稿':event.status==='OFFLINE'?'已下线':event.ended?'已结束':event.accepting?'报名中':'报名截止'}}</span>
        <span>{{dateLabel(event)}}　{{event.place}}</span>
        <span>{{event.native?'常规活动报名':event.size===1?'个人报名':'每队 '+event.size+' 人'}}</span>
        <span>{{event.status==='DRAFT'?'上线后可发证':event.native?(event.certEnabled?'可按获奖名单发证':'已关闭发证'):event.certEnabled?'支持线上报名发证和线下名单补录':'只发布成绩'}}</span>
      </div>
      <el-tabs v-model="tab" @tab-change="page=1">
        <el-tab-pane v-for="s in tabs" :key="s.name" :name="s.name" :label="s.name+' '+s.total"/>
      </el-tabs>
      <div class="cup-filters">
        <el-input v-model="query" clearable :prefix-icon="Search" placeholder="队名、姓名、学校、老师或证书编号" style="width:295px" @input="page=1"/>
        <el-select v-if="event.groups.length" v-model="group" clearable placeholder="全部组别" style="width:150px" @change="page=1">
          <el-option v-for="g in event.groups" :key="g" :value="g"/>
        </el-select>
        <el-button @click="query='';group='';tab='全部';page=1">重置</el-button>
        <span class="cup-help">{{event.native?'常规报名及核销在机构工作台办理。':'签到时请核对参赛凭证上的 8 位码。'}}</span>
      </div>
      <el-table v-loading="loading" :data="rows" row-key="id" stripe>
        <el-table-column label="报名 / 来源" min-width="165">
          <template #default="{row:r}"><strong>{{r.team}}</strong><div class="muted">{{r.kind==='team'?[r.region,r.group,r.sessionLabel].filter(Boolean).join(' · '):'单人证书'}}</div></template>
        </el-table-column>
        <el-table-column label="参赛者 / 学校" min-width="188">
          <template #default="{row:r}"><div v-for="(m,i) in r.members" :key="i">{{m.name}}　<span class="muted">{{m.school}}</span></div></template>
        </el-table-column>
        <el-table-column label="报到 / 场次" min-width="132">
          <template #default="{row:r}">{{r.slot||'—'}}<div class="muted">{{r.court}}</div></template>
        </el-table-column>
        <el-table-column label="状态" width="105"><template #default="{row:r}"><el-tag :type="iconType(r.status)">{{r.status}}</el-tag></template></el-table-column>
        <el-table-column label="成绩 / 奖项" min-width="138">
          <template #default="{row:r}">{{r.award||'—'}}<div class="muted">{{r.score||(r.kind==='quick'&&r.status==='已发布'?(r.claimed?'已领取':'待领取'):'')}}</div></template>
        </el-table-column>
        <el-table-column label="更新时间" width="126"><template #default="{row:r}">{{prettyTime(r.updated)}}</template></el-table-column>
        <el-table-column label="操作" width="159" fixed="right">
          <template #default="{row:r}">
            <el-button link type="primary" @click="inspect(r as Entry)">{{action(r as Entry)}}</el-button>
            <el-button v-if="['待审核','待签到'].includes(r.status)" link @click="open('return',r as Entry)">退回</el-button>
            <el-button v-if="r.status==='已发布'" link type="danger" @click="open('revoke',r as Entry)">撤回</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="cup-empty">
            <strong>{{list.length?'没有符合条件的记录':'还没有参赛记录'}}</strong>
            <div v-if="!list.length">{{event.ended?(event.certEnabled?'可根据获奖名单补录，已结束的赛事不再接受报名。':'赛事已结束，未开启电子证书。'):event.status==='DRAFT'?'在基本信息中安排场次并上线后，客户即可查看。':'客户版 → '+event.cityName+' → 赛事研学 → 活动报名'}}</div>
            <el-button v-if="!list.length&&event.certEnabled&&event.canIssue&&event.status==='PUBLISHED'" type="primary" plain @click="open('quick')">从线下名单出证</el-button>
          </div>
        </template>
      </el-table>
      <el-pagination v-model:current-page="page" class="cup-page" :total="filteredRows.length" :page-size="10" layout="total, prev, pager, next"/>
    </section>

    <el-drawer v-if="event" v-model="show" :size="'min(596px, 100vw)'" :title="titles[op]" :close-on-click-modal="false" destroy-on-close>
      <div class="cup-panel">
        <h3>{{event.title}}</h3>
        <div v-if="selected" class="cup-details">
          <div class="cup-between"><strong>{{selected.team}}</strong><el-tag :type="iconType(selected.status)">{{selected.status}}</el-tag></div>
          <div v-if="selected.kind==='team'" class="muted">{{[selected.region,selected.group,selected.sessionLabel].filter(Boolean).join(" · ")}}　{{selected.slot}} {{selected.court}}</div>
          <div class="cup-person" v-for="(m,i) in selected.members" :key="i">
            <b>{{m.name}}</b><span>{{[m.school,m.teacher?'指导老师 '+m.teacher:'',...Object.entries(m.extra||{}).map(([k,v])=>k+' '+v)].filter(Boolean).join(' · ')}}</span>
            <span v-if="selected.present">{{selected.present.includes(i)?'已到场':'缺席'}}</span>
          </div>
          <div v-if="selected.status==='已发布'"> {{selected.score}}　<strong>{{selected.award}}</strong></div>
          <div v-if="selected.reason&&selected.status!=='已发布'" class="muted">{{selected.reason}}</div>
        </div>
        <el-form label-position="top" :class="{'cup-quick':op==='quick'}" @submit.prevent="submit">
          <template v-if="op==='quick'">
            <el-checkbox v-model="form.qualified">已核实本人实际到场、获奖记录与发证授权</el-checkbox>
            <p class="muted">按线下获奖名单填写。提交后可下载图片和 PDF，或让参赛者凭领取码领取。</p>
            <el-form-item v-for="f in printFields(event)" :key="f.key" required :label="f.label">
              <el-input v-model.trim="form[f.key]" :maxlength="f.len" :placeholder="'请输入'+f.label" clearable />
            </el-form-item>
          </template>
          <template v-if="op==='approve'">
            <el-form-item label="参赛资格" required>
              <el-checkbox v-model="form.qualified">已按本场规则核对参赛资格</el-checkbox>
            </el-form-item>
            <el-form-item label="报到时间（北京时间）" required><el-time-select v-model="form.slot" start="06:00" step="00:05" end="22:00" /></el-form-item>
            <el-form-item label="场次及场地" required><el-input v-model.trim="form.court" placeholder="例如  第 3 场 · A 区 1 号场" maxlength="36"/></el-form-item>
            <p class="muted">审核通过后，参赛者可在客户版参赛凭证上查看安排和签到码。</p>
          </template>
          <template v-if="op==='check' && selected">
            <el-form-item label="到场队员" required>
              <el-checkbox-group v-model="form.present">
                <el-checkbox v-for="(m,i) in selected.members" :key="i" :value="i">{{m.name}}</el-checkbox>
              </el-checkbox-group>
            </el-form-item>
            <el-form-item label="参赛凭证" required><el-input v-model.trim="form.code" placeholder="输入客户出示的 8 位签到码" maxlength="8"/></el-form-item>
            <p class="muted">请按现场情况勾选，发证仅限签到人员。</p>
          </template>
          <template v-if="op==='return'||op==='revoke'">
            <el-alert v-if="op==='revoke'" type="warning" :closable="false" :title="selected?.kind==='team'?'已发布的成绩和证书将撤回，之后可重新录入。':'领取码和已领取的样张会失效，如需更正请重新出证。'"/>
            <el-form-item :label="op==='return'?'退回原因（队伍可见）':'撤回原因（客户可见）'" required>
              <el-input v-model.trim="form.reason" type="textarea" :rows="3" maxlength="120" show-word-limit placeholder="请说明原因"/>
            </el-form-item>
          </template>
          <el-form-item v-if="op==='publish'" label="最终成绩" required><el-input v-model.trim="form.score" placeholder="按裁判记录填写，如 3 胜 1 负，积分 9 分" maxlength="60"/></el-form-item>
          <el-form-item v-if="['quick','publish'].includes(op)" label="奖项" required>
            <el-select v-model="form.award" placeholder="按主办方确认的结果选择" @change="index=0">
              <el-option v-for="a in event.awards" :key="a" :value="a"/>
              <el-option v-if="op==='publish'" value="未获奖" label="未获奖（仅公布成绩）"/>
            </el-select>
          </el-form-item>
          <template v-if="activeCert">
            <div class="cup-between"><b>{{op==='cert'?'电子证书':'证书预览'}}</b>
              <el-radio-group v-if="selected && (selected.present?.length||0)>1" v-model="index" size="small">
                <el-radio-button v-for="(id,i) in selected.present" :key="i" :value="i">{{selected.members[id]?.name}}</el-radio-button>
              </el-radio-group>
            </div>
            <el-alert v-if="artError" type="error" :title="artError"/>
            <el-image v-else-if="artwork" :src="artwork" :preview-src-list="[artwork]" :preview-teleported="true" class="cup-art" alt="电子证书"/>
            <div v-if="op==='cert'&&selected">
              <div class="muted">编号 {{activeCert.number}} · {{selected.published&&prettyTime(selected.published)}} 发布</div>
              <div v-if="selected.claim" class="cup-delivery">
                领取码　<b>{{selected.claim}}</b> <el-button link type="primary" @click="copy(selected.claim)">复制</el-button>
                <div>客户在「我的 → 活动报名 → 领取证书」输入此码。限一个账号领取。</div>
              </div>
              <p v-else class="muted">{{selected.kind==='team'?'已同步到报名账号的「我的报名」。':'已由客户领取。'}}</p>
            </div>
          </template>
        </el-form>
      </div>
      <template #footer>
        <el-alert v-if="issue" type="error" :closable="false" :title="issue" style="margin-bottom:10px"/>
        <div class="cup-actions">
          <el-button v-if="op==='cert'&&selected?.kind==='quick'" @click="open('quick')">继续出证</el-button>
          <el-button v-else @click="show=false">{{primary[op]?'取消':'关闭'}}</el-button>
          <template v-if="op==='cert'&&activeCert&&artwork">
            <el-button :icon="Download" @click="saveCert('png')">保存图片</el-button>
            <el-button type="primary" :icon="Download" @click="saveCert('pdf')">下载 PDF</el-button>
          </template>
          <el-button v-if="primary[op]" :type="op==='revoke'?'danger':'primary'" :loading="saving" @click="submit">
            {{op==='publish'&&(form.award==='未获奖'||!event.certEnabled)?'发布成绩':primary[op]}}
          </el-button>
        </div>
      </template>
    </el-drawer>
  </section>
</template>

<style scoped>
.contest-manager{min-width:0}
.cup-caption{display:flex;gap:8px 20px;flex-wrap:wrap;align-items:center;color:#61728d;font-size:13px;margin:12px 0}
.cup-caption span:first-child{font-weight:600;color:#1f4e95}

.cup-desk,.cup-panel{color:#233656;font-size:14px}
.cup-event,.cup-between,.cup-filters,.cup-control,.cup-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.cup-event{padding-bottom:12px;gap:18px;color:#526789}
.cup-event img{width:136px;border-radius:6px;display:block}
.cup-main{flex:1;min-width:260px}
.cup-main h2,.cup-panel h3{color:#152d53;font-size:17px;line-height:1.55;margin:0 0 7px}
.cup-filters{margin:3px 0 18px}.cup-help{margin-left:auto;font-size:13px;color:#637590}
.muted{font-size:13px;color:#617491;line-height:1.7}
.cup-empty{padding:42px 0;line-height:2.2;color:#60728b}
.cup-empty strong{font-size:16px;color:#344969}
.cup-empty button{margin-top:12px}
.cup-page{margin-top:16px;justify-content:flex-end}
.cup-between{justify-content:space-between}
.cup-person{display:grid;grid-template-columns:minmax(74px,auto) 1fr auto;gap:12px;padding:10px 0;border-top:1px solid #dee6f4}
.cup-details,.cup-delivery{padding:14px 17px;background:#f3f7fd;border-radius:6px;margin:16px 0;line-height:1.8;overflow-wrap:anywhere}
.cup-details .muted{margin:5px 0}.cup-delivery b{font:700 19px monospace;color:#145bd3;letter-spacing:2px;user-select:all}
.cup-art{width:100%;margin:10px 0;aspect-ratio:1.414;display:block;cursor:zoom-in}
.cup-actions{justify-content:flex-end}.cup-actions :deep(.el-button){margin:0}
.cup-panel :deep(.el-alert){margin-bottom:15px}
.cup-quick{display:grid;grid-template-columns:1fr 1fr;column-gap:16px;align-items:end}
.cup-quick>:not(.el-form-item){grid-column:1/-1}
.cup-quick :deep(.el-form-item){margin-bottom:14px;min-width:0}
.cup-quick .muted{margin:0 0 14px}
@media(max-width:500px){.cup-quick{grid-template-columns:1fr}}
</style>
