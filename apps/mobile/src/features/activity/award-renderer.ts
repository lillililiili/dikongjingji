import { drawAward, sheetPdf, type Certificate, type PrintSettings } from '../../../../shared/contest'

export interface RenderInput {
  seq: number; settings: PrintSettings; card: Certificate; format: 'preview' | 'pdf' | 'png'
}
export type RenderOutput = Pick<RenderInput,'seq'|'format'> & { data:string }
interface Receiver { callMethod(name:'receiveArtwork', value: RenderOutput):void }
interface Renderer { current?:number }

declare module '@vue/runtime-core' {
  interface ComponentCustomProperties {
    awardFrame: { draw(frame: RenderInput | null, previous: unknown, owner: Receiver): Promise<void> }
  }
}

function pdfUrl(blob:Blob):Promise<string> {
  return new Promise((resolve,reject)=>{
    const reader = new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=reject
    reader.readAsDataURL(blob)
  })
}

// App service code has no DOM. Keep the canvas and any locally entered sample data inside the WebView.
export default {
  beforeUnmount(this:Renderer) { this.current=undefined },
  methods: {
    async draw(this:Renderer, frame: RenderInput|null, _previous:unknown, owner:Receiver) {
      this.current=frame?.seq
      if (!frame) return
      const {seq,format,settings,card}=frame
      let data=''
      try {
        let image:HTMLImageElement|undefined
        if (settings.background) {
          image=new Image()
          image.crossOrigin='anonymous'
          const img=image
          await new Promise<void>((done,fail)=>{
            img.onload=()=>done()
            img.onerror=fail
            img.src=settings.background
          })
        }
        if (this.current!==seq) return
        const sheet=drawAward(settings,card,image)
        data = format==='pdf' ? await pdfUrl(sheetPdf(sheet)) :
          format==='png' ? sheet.toDataURL('image/png') : sheet.toDataURL('image/jpeg',0.94)
      } finally {
        if (this.current===seq) owner.callMethod('receiveArtwork',{ seq,format,data })
      }
    },
  },
}
