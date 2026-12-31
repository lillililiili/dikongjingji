// Shared contest DTOs and the certificate drawing used by both clients.
export type Player={ minor?:boolean; name:string; teacher:string; school:string; extra:Record<string,string> }
export type Certificate=Player & {number:string;award:string}
export type LabelKey='name'|'teacher'|'school'|'award'|'title'|'date'|'issuer'
export type Position={x:number;y:number;size:number;color:string;visible:boolean}
export type Layout=Partial<Record<LabelKey,Position>>
export type Config={
  dedicated:boolean; size:number; review:boolean; fields:string[]; groups:string[]; regions:string[]; awards:string[];
  text:string; rules:string; pictures:string[]; pages:{number:number;src:string}[];
  reports:[string,string,string][]; issuer:string; certEnabled:boolean; background:string; layout:Layout
}
export type Cup=Config & {
  canIssue:boolean; canChoose:boolean; frozen:boolean; activityVersion:number; id:string; title:string;date:string;place:string;cover:string;issuerName:string;native:boolean;status:string
  city:string;cityName:string;subtitle:string;notice:string;accepting:boolean;ended:boolean;version:number
  signed:Record<string,string>;priceMode:'FREE'|'PER_PERSON'|'INQUIRY';amount:number|null
  sessions:{id:string;label:string|null;start:string;end:string;at:string;left:number;open:boolean}[]
}
export type PrintSettings=Pick<Cup,'title'|'issuerName'|'date'|'background'|'layout'|'fields'>
export type Entry={
  id:string; activityId:string;title:string;revokedNumber?:string;kind:'team'|'quick'; status:string; team:string; group:string; region:string
  members:Player[]; version:number; certs:Certificate[]; created:string; updated:string; reason?:string
  slot?:string; court?:string; code?:string; present?:number[]; score?:string; award?:string; printing?:PrintSettings
  sessionDate?:string;sessionLabel?:string|null;sessionId?:string;reviewed?:string;attended?:string;published?:string;claim?:string;claimed?:boolean
}
export type Desk={event:Cup;items:Entry[]}
export const blankPlayer=():Player=>({name:'',teacher:'',school:'',extra:{}})
export const playerFields=[
  {key:'name',label:'姓名',len:20},{key:'teacher',label:'指导老师',len:20},{key:'school',label:'学校',len:40}
] as const
export const printFields=(e:Pick<Config,'fields'>)=>playerFields.filter(f=>e.fields.includes(f.label))
export const otherFields=(e:Pick<Config,'fields'>)=>e.fields.filter(f=>!playerFields.some(p=>p.label===f))
export const fileUrl=(e:Cup,path:string)=>e.signed?.[path]||path
export const dateLabel=(e:Cup)=>e.date?e.date.replaceAll('-','.'):'场次待安排'
export const prettyTime=(utc:string)=>utc.slice(5,16).replace('T',' ').replace('-','/')
export const setupLabels:Record<LabelKey,string>={name:'姓名',teacher:'指导老师',school:'学校',award:'奖项',title:'赛事名称',issuer:'发证单位',date:'日期'}
export const labelKeys=Object.keys(setupLabels) as LabelKey[]
export function position(e:PrintSettings,k:LabelKey):Position {
  const d:Record<LabelKey,number[]>={name:[50,46,42],teacher:[30,81,25],school:[70,81,25],award:[50,63,84],title:[50,33,33],issuer:[42,90,21],date:[75,90,21]}
  const [x,y,size]=d[k] as [number,number,number]
  return e.layout[k]??{x,y,size,color:k==='award'?'#a76c17':'#14366a',visible:true}
}
export const usableKeys=(e:PrintSettings)=>labelKeys.filter(k=>!['teacher','school'].includes(k)||e.fields.includes(setupLabels[k]))
export function printing(e:Cup, r?:Entry):PrintSettings {
  return r?.printing||{...e,date:r?.sessionDate||e.date,background:fileUrl(e,e.background)}
}
export function drawAward(cup:PrintSettings,card:Certificate,bg?:HTMLImageElement){
  const sheet=document.createElement('canvas')
  const w=1188,h=840,cx=w/2
  sheet.width=2*w; sheet.height=2*h
  const pen=sheet.getContext('2d')!
  pen.scale(2,2)
  if(!bg){
  const wash=pen.createLinearGradient(220,0,420,h)
  ;['#9fc4f7','#dceaff','#f8fbff','#e3efff','#7eaafa'].forEach((tone,i)=>wash.addColorStop(i/4,tone))
  pen.fillStyle=wash;pen.fillRect(0,0,w,h)
  // The Yellow River motif uses only original paths. Keep it away from the text.
  function current(right:boolean){
    pen.save()
    if(right){pen.translate(w,0);pen.scale(-1,1)}
    for(let i=0;i<62;i++){
      const t=i/61
      pen.beginPath()
      pen.moveTo(-4,318+t*416)
      pen.bezierCurveTo(170,690+t*130,410,580+t*239,765,960-t*170)
      pen.bezierCurveTo(930,1050-t*160,1150,667+t*120,1230,470+t*268)
      pen.lineWidth=i%10===0?4:1.5
      pen.strokeStyle=i%10===0?'#fff0b7':(i%3===0?'#fff':'rgba(27,89,180,.55)')
      pen.stroke()
    }
    pen.restore()
  }
  current(false);current(true)
  pen.fillStyle='rgba(255,255,255,.83)';pen.fillRect(28,26,w-56,h-52)
  pen.strokeStyle='#c39a51';pen.lineWidth=2;pen.strokeRect(43,41,w-86,h-82)
  pen.lineWidth=.8;pen.strokeRect(49,47,w-98,h-94)
  for(const x of [49,w-49])for(const y of [47,h-47]){
    pen.save();pen.translate(x,y);pen.scale(x>cx?-1:1,y>420?-1:1)
    pen.beginPath();pen.moveTo(0,56);pen.lineTo(14,56);pen.lineTo(14,14);pen.lineTo(56,14);pen.lineTo(56,0)
    pen.stroke();pen.fillStyle='#bd944e';pen.rotate(Math.PI/4);pen.fillRect(16,-5,10,10);pen.restore()
  }
  const ink='#173669'
  function line(str:string,y:number,size:number,max:number,color:string|CanvasGradient=ink,x=cx,weight=600,serif=false){
    pen.font=weight+' '+size+'px '+(serif?'"STSong","SimSun","Songti SC",serif':'"Microsoft YaHei","PingFang SC",sans-serif')
    pen.textAlign='center';pen.fillStyle=color;pen.fillText(str,x,y,max)
  }
  function gilded(text:string,base:number,size:number){
    const metal=pen.createLinearGradient(0,base-size,0,base)
    metal.addColorStop(0,'#9a6517');metal.addColorStop(.45,'#deb053');metal.addColorStop(1,'#945714')
    pen.shadowColor='#f3dba2';pen.shadowOffsetY=2
    line(text,base,size,730,metal,cx,900,true)
    pen.shadowOffsetY=0;pen.shadowColor='transparent'
  }
  gilded('荣 誉 证 书',189,78)
  for(const x of [-1,1]){
    pen.save(); pen.translate(cx,160);pen.scale(x,1)
    pen.strokeStyle='#bf9548';pen.beginPath();pen.moveTo(242,0);pen.lineTo(389,0);pen.stroke()
    pen.translate(232,0);pen.rotate(Math.PI/4);pen.fillStyle='#bf9548';pen.fillRect(-5,-5,10,10);pen.restore()
  }
  }else{
    pen.fillStyle='#fff';pen.fillRect(0,0,w,h)
    const ratio=Math.min(w/bg.width,h/bg.height)
    pen.drawImage(bg,(w-bg.width*ratio)/2,(h-bg.height*ratio)/2,bg.width*ratio,bg.height*ratio)
  }
  const values:Record<LabelKey,string>={
    name:card.name,teacher:card.teacher,school:card.school,award:card.award,
    title:cup.title,issuer:cup.issuerName,date:cup.date.replaceAll('-','.')
  }
  pen.textBaseline='middle'
  pen.textAlign='center'
  for(const k of usableKeys(cup)){
    const p=position(cup,k)
    if(!p.visible||!values[k])continue
    const text=(!bg&&['teacher','school'].includes(k)?setupLabels[k]+'  ':'')+values[k]
    const factor=k==='title'?.88:k==='date'?.27:['teacher','school'].includes(k)?.38:k==='issuer'?.51:.72
    const center=p.x/100*w, y=p.y/100*h
    pen.font=(k==='award'||k==='name'?'700 ':'600 ')+p.size+'px '+(k==='award'||k==='name'?'"STSong","SimSun",serif':'"Microsoft YaHei","PingFang SC",sans-serif')
    pen.fillStyle=p.color
    const max=Math.min(w*factor,Math.max(18,Math.min(center,w-center)*2-14))
    if(k==='title'&&pen.measureText(text).width>max*1.17&&!bg && !cup.layout.title){
      const split=text.indexOf(' · ')>7?text.indexOf(' · '):Math.ceil(text.length/2)
      pen.fillText(text.slice(0,split),center,y-18,max)
      pen.fillText(text.slice(split).replace(/^ · /,''),center,y+21,max)
    }else pen.fillText(text,center,y,max)
  }
  pen.save()
  pen.fillStyle='rgba(255,255,255,.85)';pen.fillRect(808,62,289,35)
  pen.fillStyle='#83511b';pen.font='bold 18px sans-serif';pen.fillText(card.number?'有效状态以平台记录为准':'样张  ·  非正式凭证',953,80)
  pen.fillStyle='rgba(255,255,255,.82)';pen.fillRect(90,62,280,35)
  pen.fillStyle='#53647d';pen.font='16px sans-serif';pen.fillText('编号  '+(card.number||'预览'),230,80,264)
  pen.restore()
  return sheet
}
// Embed the exact same pixels in a single landscape A4 page, independent of printer settings.
export function sheetPdf(sheet:HTMLCanvasElement){
  const img=Uint8Array.from(atob(sheet.toDataURL('image/jpeg',.97).split(',')[1]!),s=>s.charCodeAt(0))
  const parts:BlobPart[]=[], offsets=[0]
  let length=0
  const append=(s:string)=>{parts.push(s);length+=s.length}
  const obj=(text:string)=>{offsets.push(length);append((offsets.length-1)+' 0 obj\n'+text)}
  append('%PDF-1.4\n')
  obj('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')
  obj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /Sheet 4 0 R >> >> /Contents 5 0 R >>\nendobj\n')
  obj('<< /Type /XObject /Subtype /Image /Width '+sheet.width+' /Height '+sheet.height+' /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode /Length '+img.length+' >>\nstream\n')
  parts.push(img);length+=img.length;append('\nendstream\nendobj\n')
  const page='q 842 0 0 595 0 0 cm /Sheet Do Q\n'
  obj('<< /Length '+page.length+' >>\nstream\n'+page+'endstream\nendobj\n')
  const xref=length
  append('xref\n0 6\n0000000000 65535 f \n')
  offsets.slice(1).forEach(offset=>append(String(offset).padStart(10,'0')+' 00000 n \n'))
  append('trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n'+xref+'\n%%EOF\n')
  return new Blob(parts,{type:'application/pdf'})
}
export function saveAward(sheet:HTMLCanvasElement,cup:PrintSettings,card:Certificate,ext:'png'|'pdf'){
  const a=document.createElement('a')
  a.download=(cup.title+'-'+card.name+'-'+card.award+'-'+(card.number||'样张')+'.'+ext).replace(/[\\/:*?"<>|]/g,'-')
  a.href=ext==='pdf'?URL.createObjectURL(sheetPdf(sheet)):sheet.toDataURL('image/png')
  document.body.appendChild(a);a.click();a.remove()
  if(ext==='pdf')setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
