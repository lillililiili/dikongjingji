export interface InlineCommand {
  id: number
  action: 'play' | 'pause' | number
  paused: boolean
}

interface Clip {
  videoId?: string
  src: string
  poster?: string
  muted: boolean
  fit: string
  fullscreen?: boolean
  command?: InlineCommand
}

interface FeedView {
  active?: HTMLVideoElement
  currentVideoId?: string
  currentSrc?: string
  lastTimeDispatchAt?: number
}

const TIMEUPDATE_THROTTLE_MS = 250

function release(video?: HTMLVideoElement) {
  if (!video) return
  video.pause()
  video.removeAttribute('src')
  video.load()
}

const renderer = {
  beforeUnmount(this: FeedView) {
    release(this.active)
    this.active = undefined
    this.currentVideoId = undefined
    this.currentSrc = undefined
  },
  methods: {
    sync(this: FeedView, clip: Clip, previous: Clip | undefined, _owner: unknown, { $el: host }: { $el: HTMLElement }) {
      const video = host.querySelector('video') ?? document.createElement('video')
      if (!video.parentNode) {
        if (this.active && this.active !== video) release(this.active)
        this.active = video
        this.currentVideoId = undefined
        this.currentSrc = undefined
        this.lastTimeDispatchAt = 0
        video.loop = video.playsInline = true
        video.preload = 'auto'
        video.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none'
        for (const type of ['playing', 'pause', 'error', 'loadedmetadata', 'seeked', 'timeupdate']) {
          video.addEventListener(type, () => {
            if (!host.isConnected) return
            if (type === 'timeupdate') {
              const now = Date.now()
              const last = this.lastTimeDispatchAt ?? 0
              const duration = video.duration
              const nearEnd = Number.isFinite(duration) && duration > 0 && duration - video.currentTime <= 0.3
              if (last > 0 && now - last < TIMEUPDATE_THROTTLE_MS && !nearEnd) return
              this.lastTimeDispatchAt = now
            } else if (type === 'seeked') {
              this.lastTimeDispatchAt = 0
            }
            const detail = {
              src: this.currentSrc,
              currentTime: video.currentTime,
              duration: video.duration,
              width: video.videoWidth,
              height: video.videoHeight,
            }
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
      const srcChanged = !video.hasAttribute('src') || this.currentSrc !== clip.src
      const clipChanged = srcChanged || (clip.videoId !== undefined && this.currentVideoId !== clip.videoId)
      if (srcChanged) {
        this.currentVideoId = clip.videoId
        this.currentSrc = clip.src
        this.lastTimeDispatchAt = 0
        video.poster = clip.poster ?? ''
        video.src = clip.src
      } else if (clipChanged) {
        this.currentVideoId = clip.videoId
        this.lastTimeDispatchAt = 0
        video.currentTime = 0
      }
      const action = clip.command?.id !== previous?.command?.id ? clip.command?.action : undefined
      if (typeof action === 'number') {
        this.lastTimeDispatchAt = 0
        video.currentTime = action
      }
      if (clip.command?.paused) video.pause()
      else if (clipChanged || action === 'play') {
        // A WebView may require a tap for audible autoplay. Leave the play button available.
        void video.play().catch(error => {
          if (error.name === 'NotAllowedError' && action !== 'play') return
          if (host.isConnected && error.name !== 'AbortError') {
            host.dispatchEvent(new CustomEvent('error', { detail: { src: this.currentSrc } }))
          }
        })
      }
    },
  },
}

export default renderer
