export type MobilePresenceTerminal =
  | 'CUSTOMER_ANDROID'
  | 'CUSTOMER_IOS'
  | 'CUSTOMER_H5'
  | 'PILOT_ANDROID'
  | 'PILOT_IOS'
  | 'PILOT_H5'

export type PresenceLeaveReason =
  | 'FOREGROUND_LEAVE'
  | 'IDLE_TIMEOUT'
  | 'LOGOUT'
  | 'IDENTITY_SWITCH'

const activeMediaPlayers = new Set<string>()
const mediaChangeListeners = new Set<(playing: boolean) => void>()

export function setPresenceMediaPlaying(playerId: string, playing: boolean): void {
  const before = activeMediaPlayers.size > 0
  if (playing) {
    activeMediaPlayers.add(playerId)
  } else {
    activeMediaPlayers.delete(playerId)
  }
  const after = activeMediaPlayers.size > 0
  if (before !== after || playing) {
    mediaChangeListeners.forEach((listener) => listener(after))
  }
}

export function isPresenceMediaPlaying(): boolean {
  return activeMediaPlayers.size > 0
}

export function clearAllPresenceMediaPlayers(): void {
  if (activeMediaPlayers.size === 0) return
  activeMediaPlayers.clear()
  mediaChangeListeners.forEach((listener) => listener(false))
}

export function subscribePresenceMediaChange(listener: (playing: boolean) => void): () => void {
  mediaChangeListeners.add(listener)
  return () => {
    mediaChangeListeners.delete(listener)
  }
}
