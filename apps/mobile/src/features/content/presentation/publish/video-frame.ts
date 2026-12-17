// H5 和 App 的 renderjs 都在 WebView 里对本地视频取帧，不读入整段视频。
interface FrameOwner { callMethod(name: 'receiveFrame', result: string): void }
interface FrameView { stopCapture?: () => void }

declare module '@vue/runtime-core' {
  interface ComponentCustomProperties {
    videoFrame: { capture(path: string, previous: unknown, owner: FrameOwner): void }
  }
}

// 少量字幕或角标不应让黑场通过。保留有实际画面的暗景。
export function hasPicture(rgba: Uint8ClampedArray): boolean {
  let visible = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] && Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) > 28) visible++
  }
  return visible > rgba.length / 4 * 0.08
}

export default {
  beforeUnmount(this: FrameView) { this.stopCapture?.() },
  methods: {
    capture(this: FrameView, path: string, _previous: unknown, owner: FrameOwner) {
      // H5 的初始空属性有时会在真实路径之后才通知到渲染层。
      if (!path) return
      this.stopCapture?.()
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.preload = 'auto'
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const timeout = setTimeout(() => finish(''), 8000)
      const stop = () => {
        clearTimeout(timeout)
        video.onloadedmetadata = video.onseeked = video.onerror = null
        video.removeAttribute('src')
        video.load()
        this.stopCapture = undefined
      }
      this.stopCapture = stop
      const finish = (result: string) => {
        if (this.stopCapture !== stop) return
        stop()
        owner.callMethod('receiveFrame', result)
      }
      const times: number[] = []
      const next = () => {
        const time = times.shift()
        if (time == null) return finish('')
        video.currentTime = time
      }
      video.onerror = () => finish('error')
      video.onloadedmetadata = () => {
        if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration)) return finish('error')
        const d = video.duration
        times.push(Math.min(1.5, d * 0.15), d * 0.32, d * 0.6, d * 0.85, d * 0.04)
        next()
      }
      video.onseeked = () => {
        if (!ctx || !('getImageData' in ctx)) return finish('')
        try {
          canvas.width = 48
          canvas.height = 32
          ctx.drawImage(video, 0, 0, 48, 32)
          if (!hasPicture(ctx.getImageData(0, 0, 48, 32).data)) return next()
          const scale = Math.min(1, 1080 / Math.max(video.videoWidth, video.videoHeight))
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const jpeg = canvas.toDataURL('image/jpeg', 0.86)
          finish(jpeg.startsWith('data:image/jpeg;base64,') ? jpeg : '')
        } catch {
          // 部分 WebView 能播放本地文件，但限制画布读取，仍可手选封面。
          finish('')
        }
      }
      video.src = path
    },
  },
}
