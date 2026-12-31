<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { Upload, Delete, RefreshLeft } from '@element-plus/icons-vue'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { blankPlayer,position,usableKeys,setupLabels,fileUrl,type Cup,type LabelKey,type Position } from '../../../../shared/contest'
import { useArtwork } from './artwork'
const props=defineProps<{spec:Cup;tab:string;title:string;organizer:string;standard:boolean;locked:boolean}>()
const emit=defineEmits<{uploading:[boolean]}>()
const a=computed(()=>props.spec)
// 未发布文件仅由已登录的运营预览。视频和 PDF 等点击时才读取。
let mounted = true
onBeforeUnmount(() => { mounted = false })
async function preview(path: string, open = false) {
  const item = a.value
  const id = /^\/api\/v1\/contest-files\/([a-f0-9-]{36})$/.exec(path)?.[1]
  if (!id) return
  const tab = open ? window.open('about:blank', '_blank') : null
  if (tab) tab.opener = null
  try {
    if (!item.signed[path]) {
      const { blob } = await http.download('/api/v1/ops/contests/files/' + id)
      if (!mounted || a.value !== item) { tab?.close(); return }
      item.signed[path] ??= URL.createObjectURL(blob)
    }
    if (tab) tab.location.replace(item.signed[path]!)
  } catch (error) {
    tab?.close()
    ElMessage.error(errorMessage(error))
  }
}
watch(() => [a.value, props.tab], () => {
  const item = a.value
  if (item.status === 'PUBLISHED') return
  if (props.tab === 'cert' && item.background) void preview(item.background)
  if (props.tab === 'rules') for (const url of item.pictures) void preview(url)
}, { immediate: true })
const drawing=computed(()=>({...a.value,title:props.title||'赛事名称',issuerName:a.value.issuer||props.organizer||'发证单位',
 date:a.value.date||'比赛日期',background:fileUrl(a.value,a.value.background)}))
const {image,error}=useArtwork(()=>drawing.value,()=>({...blankPlayer(),name:'姓名',teacher:'指导老师',school:'学校',number:'',award:a.value.awards[0]||'奖项'}))
const selected=ref<LabelKey>('name')
const point=(k:LabelKey)=>position(drawing.value,k)
const here=computed(()=>point(selected.value))
const keys=computed(()=>usableKeys(drawing.value))
function change(p:Partial<Position>,key=selected.value){a.value.layout[key]={...point(key),...p}}
let drag:{id:number;k:LabelKey;x:number;y:number;at:Position;w:number;h:number}|undefined
function down(k:LabelKey,e:PointerEvent){
  const node=e.currentTarget as HTMLElement
  selected.value=k
  const rect=node.parentElement!.getBoundingClientRect()
  node.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,k,x:e.clientX,y:e.clientY,at:point(k),w:rect.width,h:rect.height}
}
function move(e:PointerEvent){
 if(!drag||e.pointerId!==drag.id)return
 const bound=(v:number)=>Math.round(Math.min(96,Math.max(4,v))*10)/10
 change({x:bound(drag.at.x+100*(e.clientX-drag.x)/drag.w),y:bound(drag.at.y+100*(e.clientY-drag.y)/drag.h)},drag.k)
}
type FileKey='background'|'rules'|'pictures'|'图片'|'视频'
const busy=ref('')
const upload=async(e:Event,k:FileKey,i=0)=>{
 const el=e.target as HTMLInputElement,file=el.files?.[0];el.value=''
 if(!file||busy.value)return
 const item=a.value, row=item.reports[i]
 const allowed=k==='rules'?['application/pdf']:k==='视频'?['video/mp4','video/quicktime']:['image/jpeg','image/png','image/webp']
 const max=k==='视频'?32:k==='rules'?6:5
 if(!allowed.includes(file.type)||file.size>max*1024*1024){ElMessage.error('请检查文件格式，最大 '+max+' MB');return}
 busy.value=k;emit('uploading',true)
 try{
   const body=new FormData()
   body.append('file',file,file.name)
   const out=await http.request<{url:string}>('POST','/api/v1/ops/contests/files',{form:body})
   item.signed??={}
   item.signed[out.url]=URL.createObjectURL(file)
   if(k==='pictures')item.pictures.push(out.url)
   else if(k==='background')item.background=out.url
   else if(k==='rules'){item.rules=out.url;item.pages=[]}
   else if(row&&row[0]===k){row[2]=out.url;if(!row[1])row[1]=file.name.slice(0,100)}
   ElMessage.success('已上传，请保存活动')
 }catch(err){ElMessage.error(errorMessage(err))}finally{busy.value='';emit('uploading',false)}
}
const mode=computed({get:()=>a.value.size>1?'团队报名':'个人报名',set:v=>{a.value.size=v==='团队报名'?2:1}})
const more=ref('')
function addField(){
 const label=more.value.trim()
 if(!label||a.value.fields.includes(label)||['奖项','领取码','证书编号','__proto__','constructor','prototype'].includes(label))return ElMessage.warning('请填写未使用的字段名称')
 a.value.fields.push(label);more.value=''
}
function dropField(i:number){
 a.value.fields.splice(i,1)
 if(!keys.value.includes(selected.value))selected.value='name'
}
const imgTypes='image/png,image/jpeg,image/webp'
</script>
<template>
<div class="contest-panel">
  <template v-if="tab==='rules'">
    <h3>报名方式</h3>
    <div v-if="standard" class="note">收费、询价、候补或有年龄限制的活动沿用原活动报名规则。成绩和证书可按线下名单补录。</div>
    <el-form v-else-if="a.dedicated" label-width="110px" :disabled="locked">
      <el-form-item label="参赛方式">
        <el-radio-group v-model="mode" :disabled="!a.canChoose"><el-radio-button value="个人报名">个人报名</el-radio-button><el-radio-button value="团队报名">团队报名</el-radio-button></el-radio-group>
        <span v-if="a.size>1" class="spacer">每队　<el-input-number v-model="a.size" :disabled="!a.canChoose" :min="2" :max="20" :precision="0" style="width:116px"/> 人</span>
        <span class="tip">按实际人数占用所选场次的名额</span>
      </el-form-item>
      <el-form-item label="资格审核"><el-switch v-model="a.review"/><span class="tip">{{a.review?'运营审核通过后发放签到码':'提交后直接发放签到码'}}</span></el-form-item>
      <el-form-item label="参赛组别"><el-input-tag v-model="a.groups" placeholder="输入后回车，例如小学组、公开组。不分组请留空" :max="30" :maxlength="32"/></el-form-item>
      <el-form-item label="参赛地区"><el-input-tag v-model="a.regions" placeholder="选填，输入可选的区县或赛区后回车" :max="60" :maxlength="32"/></el-form-item>
      <el-form-item label="每人必填">
        <div class="flex"><el-tag v-for="(f,i) in a.fields" :key="f" :closable="!!i&&!locked" @close="dropField(i)">{{f}}</el-tag>
        <template v-if="a.fields.length<10">
          <el-input v-model="more" style="width:170px" maxlength="32" placeholder="如参赛项目" @keydown.enter.prevent="addField"/>
          <el-button @click="addField">添加字段</el-button></template>
        </div><div class="hint">姓名固定保留。学校、指导老师可移除或按原名称添加。请勿收集证件号码等敏感信息。</div>
      </el-form-item>
    </el-form>
    <div v-else class="note">沿用活动报名和机构核销。新赛事可在基本信息中选择专用报名。</div>
    <h3>通知与规则</h3>
    <el-form label-width="110px">
      <el-form-item label="规则正文"><el-input type="textarea" v-model="a.text" :rows="6" maxlength="6000" show-word-limit placeholder="填写参赛条件、竞赛安排与评奖方式。活动的报名须知会一并展示。"/></el-form-item>
      <el-form-item label="规则配图">
        <div class="flex">
          <div class="thumb" v-for="(pic,i) in a.pictures" :key="pic"><el-image :src="fileUrl(a,pic)" fit="cover" :preview-src-list="[fileUrl(a,pic)]"/><el-button link type="danger" @click="a.pictures.splice(i,1)">移除</el-button></div>
          <label v-if="a.pictures.length<9" class="upload"><el-icon><Upload/></el-icon> 添加图片<input type="file" :accept="imgTypes" @change="upload($event,'pictures')"/></label>
        </div>
      </el-form-item>
      <el-form-item label="PDF 附件">
        <div class="flex"><label class="upload">{{a.rules?'替换 PDF':'上传 PDF'}}<input type="file" accept="application/pdf" @change="upload($event,'rules')"/></label>
        <template v-if="a.rules"><el-button link type="primary" @click="preview(a.rules,true)">查看原件</el-button><el-button link type="danger" @click="a.rules='';a.pages=[]">移除</el-button></template><span class="tip">单个文件不超过 6 MB</span></div>
      </el-form-item>
    </el-form>
  </template>
  <template v-if="tab==='cert'">
    <el-form label-width="104px">
      <el-form-item label="奖项设置" required><el-input-tag v-model="a.awards" :max="30" :maxlength="32" placeholder="输入奖项后回车"/><div class="hint">发布成绩时按实际结果选取奖项。选择「未获奖」只公布成绩。</div></el-form-item>
      <el-form-item label="电子证书"><el-switch v-model="a.certEnabled" :disabled="!a.canIssue"/><span v-if="!a.canIssue" class="tip">需开通发证权限</span><span class="tip">{{a.certEnabled?'为获奖者逐人出证，已发证书保留原版式':'只发布成绩，保留已发证书'}}</span></el-form-item>
      <el-form-item label="发证单位" v-if="a.certEnabled"><el-input v-model="a.issuer" maxlength="90" :placeholder="organizer||'默认使用活动主办机构'"/></el-form-item>
    </el-form>
    <div v-if="a.certEnabled" class="designer">
      <div>
        <div class="tools"><b>证书排版</b><div class="flex">
          <label class="upload"><el-icon><Upload/></el-icon> {{a.background?'更换底图':'上传空白底图'}}<input type="file" :accept="imgTypes" @change="upload($event,'background')"/></label>
          <el-button v-if="a.background" link @click="a.background=''">使用默认底图</el-button>
        </div></div>
        <div class="sheet" data-testid="layout">
          <img v-if="image" :src="image" alt="证书预览" draggable="false"><span v-else>{{error||'正在加载…'}}</span>
          <template v-for="k in keys" :key="k"><button v-if="point(k).visible" type="button" class="handle" :class="{current:selected===k}" :aria-label="'拖动'+setupLabels[k]" :data-testid="'drag-'+k"
            :style="{left:point(k).x+'%',top:point(k).y+'%',width:k==='title'?'65%':k==='issuer'?'31%':'19%',height:Math.max(6,point(k).size/7)+'%'}"
            @focus="selected=k" @pointerdown="down(k,$event)" @pointermove="move" @lostpointercapture="drag=undefined"></button></template>
        </div>
        <p class="hint">拖动文字调整位置，也可右侧微调。支持 JPG、PNG、WebP，建议使用横向 A4 空白底图。</p>
      </div>
      <div class="options">
        <b>文字设置</b>
        <div class="picks"><button v-for="k in keys" :key="k" type="button" :class="{picked:selected===k}" @click="selected=k">{{setupLabels[k]}}</button></div>
        <div class="setting">显示{{setupLabels[selected]}} <el-switch :model-value="here.visible" @change="change({visible:!!$event})"/></div>
        <div class="setting" v-for="axis in (['x','y','size'] as const)" :key="axis">
          {{axis==='x'?'水平 %':axis==='y'?'垂直 %':'字号'}}<el-input-number :model-value="here[axis]" :min="axis==='size'?12:4" :max="96" controls-position="right" style="width:105px" @change="val=>val&&change({[axis]:val})"/>
        </div>
        <div class="setting">文字颜色 <input type="color" :value="here.color" @input="change({color:($event.target as HTMLInputElement).value})"></div>
        <el-button link :icon="RefreshLeft" @click="a.layout={}">重置文字排版</el-button>
      </div>
    </div>
  </template>
  <template v-if="tab==='reports'">
    <div class="tools"><h3>赛事回顾</h3><el-button plain type="primary" :disabled="a.reports.length>=20" @click="a.reports.push(['公众号文章','',''])">添加回顾</el-button></div>
    <div class="hint">上传现场图片、视频，或添加公众号文章和其他 HTTPS 链接。保存后将按此顺序展示在活动详情。</div>
    <el-empty v-if="!a.reports.length" description="还没有赛事回顾" :image-size="88"/>
    <div v-for="(r,i) in a.reports" :key="i" class="report">
      <span>{{i+1}}</span>
      <el-button style="order:5" type="danger" link :icon="Delete" aria-label="移除回顾" @click="a.reports.splice(i,1)"/>
      <el-select v-model="r[0]" @change="r[2]=''"><el-option v-for="v in ['公众号文章','图片','视频','链接','赛场影像','图文报道']" :key="v" :value="v"/></el-select>
      <el-input v-model="r[1]" maxlength="100" placeholder="回顾标题"/>
      <div v-if="r[0]==='图片'||r[0]==='视频'" class="flex"><label class="upload">{{r[2]?'替换':'上传'}}{{r[0]}}<input type="file" :accept="r[0]==='图片'?imgTypes:'video/mp4,video/quicktime'" @change="upload($event,r[0]==='图片'?'图片':'视频',i)"/></label>
      <el-button v-if="r[2]" link type="primary" @click="preview(r[2],true)">查看</el-button><span v-else class="tip">{{r[0]==='图片'?'5':'32'}} MB 以内</span></div>
      <el-input v-else v-model.trim="r[2]" placeholder="https://"/>
    </div>
  </template>
  <div v-if="busy" class="note">文件上传中…</div>
</div>
</template>
<style scoped>
.contest-panel{max-width:990px;padding:4px 0 16px;font-size:14px;color:#243653}
h3{font-size:16px;margin:10px 0 20px}
.note,.hint,.tip{color:#63738d;font-size:13px;line-height:1.65}
.tip{margin-left:12px}.hint{margin-top:6px;width:100%}.note{margin-bottom:18px}
.flex,.tools,.setting,.upload{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.spacer{margin-left:20px}.tools,.setting{justify-content:space-between;margin:0 0 14px}
.upload{cursor:pointer;border:1px solid #c3d4f1;color:#185cc6;padding:0 12px;border-radius:5px;line-height:30px;background:#fff;gap:6px}
.upload:hover,.upload:focus-within{background:#edf5ff}.upload input{position:absolute;width:1px;height:1px;opacity:0}
.designer{display:grid;grid-template-columns:minmax(0,1fr) 232px;gap:24px;border-top:1px solid #e5eaf2;padding-top:20px}
.sheet{position:relative;aspect-ratio:1188/840;background:#f0f4fa;user-select:none}.sheet img{display:block;width:100%;height:100%;pointer-events:none}
.handle{position:absolute;transform:translate(-50%,-50%);border:1px dashed transparent;background:transparent;touch-action:none;cursor:move}
.handle:hover,.current{border-color:#176deb;background:#116eff0a}
.options{border-left:1px solid #e5eaf2;padding:6px 0 0 18px}
.picks{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:15px 0}
.picks button{min-height:30px;background:white;border:1px solid #dae1ed;border-radius:4px;color:inherit;cursor:pointer}
.picks .picked{background:#ecf4ff;border-color:#438dfb;color:#145cb6}
.thumb :deep(.el-image){display:block;width:90px;height:64px}
.report{display:grid;grid-template-columns:20px 130px minmax(145px,1fr) minmax(220px,1.3fr) 34px;align-items:center;gap:10px;padding:16px 0;border-bottom:1px solid #edf0f6}
@media(max-width:1080px){.designer{grid-template-columns:1fr}.options{border-left:none;padding:8px}.picks{grid-template-columns:repeat(4,1fr)}.report{grid-template-columns:20px 124px auto}.report>:nth-child(4){grid-column:2/4}}
</style>
