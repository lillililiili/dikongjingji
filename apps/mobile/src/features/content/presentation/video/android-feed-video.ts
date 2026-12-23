export interface InlineCommand {
  id: number
  action: 'play' | 'pause' | number
  paused: boolean
}

interface Clip {
  src: string
  poster?: string
  muted: boolean
  fit: string
  fullscreen?: boolean
  command?: InlineCommand
}

interface FeedView { active?: HTMLVideoElement }

function release(video?: HTMLVideoElement) {
  if (!video) return
  video.pause()
  video.removeAttribute('src')
  video.load()
}

const renderer = {
  beforeUnmount(this: FeedView) { release(this.active) },
  methods: {
    sync(this: FeedView, clip: Clip, previous: Clip | undefined, _owner: unknown, { $el: host }: { $el: HTMLElement }) {
      // The host is keyed by video ID. A detached clip must not update its successor.
      const video = host.querySelector('video') ?? document.createElement('video')
      if (!video.parentNode) {
        release(this.active)
        this.active = video
        video.loop = video.playsInline = true
        video.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none'
        for (const type of ['playing', 'pause', 'error', 'loadedmetadata', 'seeked', 'timeupdate']) {
          video.addEventListener(type, () => {
            if (!host.isConnected) return
            const detail = { currentTime: video.currentTime, duration: video.duration, width: video.videoWidth, height: video.videoHeight }
            host.dispatchEvent(new CustomEvent(type === 'playing' ? 'play' : type, { detail }))
          })
        }
        host.appendChild(video)
      }
      video.muted = clip.muted
      if (clip.fullscreen !== previous?.fullscreen || !previous) {
        video.controls = Boolean(clip.fullscreen)
        video.style.pointerEvents = clip.fullscreen ? 'auto' : 'none'
        video.setAttribute('controlslist', 'nofullscreen')
      }
      video.style.objectFit = clip.fit
      const changed = video.getAttribute('src') !== clip.src
      if (changed) {
        if (clip.poster) video.poster = clip.poster
        video.src = clip.src
      }
      const action = clip.command?.id !== previous?.command?.id ? clip.command?.action : undefined
      if (typeof action === 'number') video.currentTime = action
      if (clip.command?.paused) video.pause()
      else if (changed || action === 'play') {
        // A WebView may require a tap for audible autoplay. Leave the play button available.
        void video.play().catch(error => {
          if (error.name === 'NotAllowedError' && action !== 'play') return
          if (host.isConnected && error.name !== 'AbortError') {
            host.dispatchEvent(new CustomEvent('error'))
          }
        })
      }
    },
  },
}

export default renderer
