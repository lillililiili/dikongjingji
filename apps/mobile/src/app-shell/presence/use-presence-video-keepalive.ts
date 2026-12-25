import { onHide } from '@dcloudio/uni-app'
import { onUnmounted, watch, type WatchSource } from 'vue'

import { setPresenceMediaPlaying } from './presence-media-state'

let sequence = 0

/**
 * 绑定视频 / 录播课播放器的活跃保活状态：
 * - 正在前台播放期间（play / timeupdate）持续保活，不触发 5 分钟无操作离线；
 * - 暂停、播放完毕、播放报错、切走页面或组件卸载时立即解除保活，从此秒起重新开始 5 分钟无操作倒计时。
 */
export function usePresenceVideoKeepAlive(
  prefix: string,
  playingSource?: WatchSource<boolean>,
) {
  const playerId = `${prefix}-${++sequence}`

  if (playingSource) {
    watch(
      playingSource,
      (isPlaying) => {
        setPresenceMediaPlaying(playerId, Boolean(isPlaying))
      },
      { immediate: true },
    )
  }

  function onPlay(): void {
    setPresenceMediaPlaying(playerId, true)
  }

  function onTimeUpdate(): void {
    setPresenceMediaPlaying(playerId, true)
  }

  function onPause(): void {
    setPresenceMediaPlaying(playerId, false)
  }

  function onEnded(): void {
    setPresenceMediaPlaying(playerId, false)
  }

  function onError(): void {
    setPresenceMediaPlaying(playerId, false)
  }

  onHide(() => {
    setPresenceMediaPlaying(playerId, false)
  })

  onUnmounted(() => {
    setPresenceMediaPlaying(playerId, false)
  })

  return {
    playerId,
    onPlay,
    onTimeUpdate,
    onPause,
    onEnded,
    onError,
  }
}
