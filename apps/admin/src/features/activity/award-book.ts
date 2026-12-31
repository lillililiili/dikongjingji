import { AwardArchive, workbookParts } from './award-archive'
import { drawAward,sheetPdf,printing,type Entry,type Cup } from '../../../../shared/contest'
const xml=(t:string)=>t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
function download(blob:Blob,name:string){
 const a=document.createElement('a')
 a.download=name.replace(/[\\/:*?"<>|]/g,'-')
 a.href=URL.createObjectURL(blob)
 document.body.appendChild(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),45000)
}
function book(rows:string[][]){
 const z=new AwardArchive()
 const types='application/vnd.openxmlformats-officedocument.spreadsheetml.'
 const links=(target:string,kind:string)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+kind+'" Target="'+target+'"/></Relationships>'
 z.add('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+types+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+types+'worksheet+xml"/></Types>')
 z.add('_rels/.rels',links('xl/workbook.xml','officeDocument'))
 z.add('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="获奖名单" sheetId="1" r:id="rId1"/></sheets></workbook>')
 z.add('xl/_rels/workbook.xml.rels',links('worksheets/sheet1.xml','worksheet'))
 z.add('xl/worksheets/sheet1.xml','<worksheet xmlns="'+main+'"><cols><col min="1" max="7" width="25" customWidth="1"/></cols><sheetData>'+rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+xml(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>')
 return z
}
export async function exportBook(rows:string[][],name:string){
 download(await book(rows).blob(),name+'.xlsx')
}
export async function exportBatch(e:Cup,rows:Entry[]){
 const z=new AwardArchive()
 const codes=[['姓名','指导老师','学校','奖项','编号','领取码']]
 let current='',bg:HTMLImageElement|undefined
 for(const row of rows){
   const spec=printing(e,row)
   if(current!==spec.background){
     current=spec.background
     bg=undefined
     if(current){bg=new Image();bg.src=current;await bg.decode()}
   }
   for(const c of row.certs){
     z.add((c.number+'-'+c.name+'.pdf').replace(/[\\/:*?"<>|]/g,'-'),sheetPdf(drawAward(spec,c,bg)))
     codes.push([c.name,c.teacher,c.school,c.award,c.number,row.claim||'已领取'])
   }
 }
 z.add('领取码.xlsx',await book(codes).blob())
 download(await z.blob(),e.title+'-电子证书.zip')
}
export async function readBook(f:File){
 if(!/\.xlsx$/i.test(f.name)||f.size>2*1024*1024)throw Error('请选择不超过 2 MB 的 .xlsx 文件')
 const z=workbookParts(await f.arrayBuffer())
 async function read(name:string){
   const item=z.get(name)
   if(!item)throw Error('工作表不存在')
   const source=await item()
   if(/<!DOCTYPE/i.test(source))throw Error('请使用标准 Excel 文件')
   const doc=new DOMParser().parseFromString(source,'application/xml')
   if(doc.querySelector('parsererror'))throw Error('无法读取工作表')
   return doc
 }
 const strings=z.has('xl/sharedStrings.xml')?Array.from((await read('xl/sharedStrings.xml')).querySelectorAll('si'),n=>n.textContent||''):[]
 const sheet=await read('xl/worksheets/sheet1.xml')
 const out:string[][]=[]
 for(const row of Array.from(sheet.querySelectorAll('sheetData row'))){
    const cells:string[]=[]
    for(const c of Array.from(row.querySelectorAll('c'))){
      if(c.querySelector('f'))throw Error('请将公式粘贴为纯文本后导入')
      const column=(c.getAttribute('r')||'').replace(/\d/g,'')
      const v=c.querySelector('v')?.textContent||''
      const value=c.getAttribute('t')==='s'?strings[Number(v)]:c.getAttribute('t')==='inlineStr'?c.querySelector('is')?.textContent:v
      if(value?.trim()){
        if(!/^[A-J]$/.test(column))throw Error('请按模板填写列')
        cells[column.charCodeAt(0)-65]=value.trim()
      }
    }
    if(cells.length)out.push(cells)
    if(out.length>201)throw Error('一次最多导入 200 人')
 }
 return out
}
