// The award workflow uses standard .xlsx (XML parts) and a ZIP of generated PDFs.
// Write stored entries, and read only the two bounded XML parts used by the template.
const text = new TextEncoder()
const decoder = new TextDecoder('utf-8', {fatal:true})
const crc = Array.from({length:256}, (_, i) => {
  for (let bit=0;bit<8;bit++) i=(i>>>1)^((i&1) ? 0xedb88320 : 0)
  return i >>> 0
})
function checksum(data: Uint8Array) {
  let value = 0xffffffff
  for (const b of data) value = (value >>> 8) ^ crc[(value ^ b) & 255]!
  return (~value) >>> 0
}
function check(ok:boolean) { if(!ok) throw new Error('请使用有效的 Excel 模板，单张工作表不超过 4 MB') }

export class AwardArchive {
  private parts = new Map<string, string | Blob | Uint8Array>()
  add(name:string, data:string | Blob | Uint8Array) { this.parts.set(name, data) }
  async blob() {
    const files:BlobPart[] = [], records:BlobPart[] = []
    let offset=0, indexBytes=0
    for (const [key, part] of this.parts) {
      const name=text.encode(key)
      const data=typeof part==='string' ? text.encode(part) : part instanceof Blob ?
        new Uint8Array(await part.arrayBuffer()) : new Uint8Array(part)
      const header=new DataView(new ArrayBuffer(30))
      header.setUint32(0,0x04034b50,true)
      header.setUint16(4,20,true)
      header.setUint16(6,0x800,true)
      header.setUint16(12,33,true)
      header.setUint32(14,checksum(data),true)
      header.setUint32(18,data.length,true)
      header.setUint32(22,data.length,true)
      header.setUint16(26,name.length,true)
      const entry = new DataView(new ArrayBuffer(46))
      entry.setUint32(0,0x02014b50,true)
      entry.setUint16(4,20,true)
      new Uint8Array(entry.buffer,6).set(new Uint8Array(header.buffer,4))
      entry.setUint32(42,offset,true)
      files.push(header.buffer,name,data)
      records.push(entry.buffer,name)
      offset += 30 + name.length + data.length
      indexBytes += 46 + name.length
    }
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0,0x06054b50,true)
    end.setUint16(8,this.parts.size,true)
    end.setUint16(10,this.parts.size,true)
    end.setUint32(12,indexBytes,true)
    end.setUint32(16,offset,true)
    return new Blob([...files,...records,end.buffer],{type:'application/zip'})
  }
}

export function workbookParts(bytes:ArrayBuffer) {
  const data=new DataView(bytes)
  const u16=(index:number)=>data.getUint16(index,true)
  const u32=(index:number)=>data.getUint32(index,true)
  let end=data.byteLength-22
  while(end>=0 && u32(end)!==0x06054b50) end--
  check(end>=0 && u16(end+10)<=512 && u32(end+16)+u32(end+12)===end)
  const xml=new Map<string,()=>Promise<string>>()
  let cursor=u32(end+16)
  for(let i=0;i<u16(end+10);i++){
    const pos=cursor
    check(pos+46<=end && u32(pos)===0x02014b50)
    const name=decoder.decode(new Uint8Array(bytes,pos+46,u16(pos+28)))
    cursor+=46+u16(pos+28)+u16(pos+30)+u16(pos+32)
    if(!['xl/sharedStrings.xml','xl/worksheets/sheet1.xml'].includes(name))continue
    check(!xml.has(name))
    xml.set(name,async()=>{
      const local=u32(pos+42), size=u32(pos+24), method=u16(pos+10)
      check(size<=4_000_000 && u32(local)===0x04034b50 && (method===0 || method===8))
      const start=local+30+u16(local+26)+u16(local+28)
      check(start+u32(pos+20)<=u32(end+16))
      const source=new Blob([bytes.slice(start,start+u32(pos+20))]).stream()
      const reader=(method===8 ? source.pipeThrough(new DecompressionStream('deflate-raw')) : source).getReader()
      const result=new Uint8Array(size)
      let length=0
      try {
        for (;;) {
          const chunk=await reader.read()
          if(chunk.done)break
          check(length+chunk.value.length<=size)
          result.set(chunk.value,length)
          length+=chunk.value.length
        }
      } finally {await reader.cancel()}
      check(length===size && checksum(result)===u32(pos+16))
      return decoder.decode(result)
    })
  }
  return xml
}
