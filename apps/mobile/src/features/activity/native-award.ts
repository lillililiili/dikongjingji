import type { RenderOutput } from './award-renderer'

// Only write on a user-initiated save, to the app's private directory.
export function openAwardFile(result:RenderOutput) {
  // #ifdef APP-PLUS
  const fail=()=>uni.showToast({ title:'文件打开失败，请重试',icon:'none' })
  const name='award-'+Date.now()+'.'+result.format
  plus.io.requestFileSystem(plus.io.PRIVATE_DOC, fs=>{
    if (!fs.root) return fail()
    fs.root.getFile(name,{create:true,exclusive:true},file=>{
      file.createWriter(writer=>{
        writer.onerror=fail
        writer.onwrite=()=>plus.runtime.openFile(file.toLocalURL(),{},fail)
        writer.writeAsBinary(result.data.slice(result.data.indexOf(',')+1))
      },fail)
    },fail)
  },fail)
  // #endif
}
