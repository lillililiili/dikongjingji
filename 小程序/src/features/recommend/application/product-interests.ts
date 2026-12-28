export interface ProductInterests {
  owner: string
  viewed: string[]
  searched: string[]
}

const limits = { viewed: 20, searched: 12 }
type Signal = keyof typeof limits
interface Entry { owner: string; kind: Signal; id: string; at: number }
interface State { enabled: boolean; entries: Entry[] }
const retention = 14 * 86_400_000
const productId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

// Only identifiers of products that were actually returned. Never keep the search text or a token.
export function createProductInterests(device: {
  read(): string
  write(value: string): void
  owner(): string | null
  now(): number
}) {
  function currentOwner(): string | null {
    try {
      return device.owner()
    } catch {
      // The login context also uses local storage, which a browser can block.
      return null
    }
  }

  function read(): State {
    try {
      const raw = device.read()
      if (!raw) return { enabled: true, entries: [] }
      const state: State = JSON.parse(raw)
      if (state.enabled !== true || !Array.isArray(state.entries)) return { enabled: false, entries: [] }
      const now = device.now()
      const entries = state.entries.filter(entry => entry && typeof entry.owner === 'string'
        && (entry.kind === 'viewed' || entry.kind === 'searched') && productId.test(entry.id)
        && Number.isFinite(entry.at) && entry.at <= now && now - entry.at < retention)
      if (entries.length !== state.entries.length) device.write(JSON.stringify({ enabled: true, entries }))
      return { enabled: true, entries }
    } catch {
      return { enabled: false, entries: [] }
    }
  }

  function record(owner: string | null, kind: Signal, ids: string[]): void {
    if (!owner || currentOwner() !== owner || !ids.length) return
    const state = read()
    if (!state.enabled) return
    const at = device.now()
    const next = [...new Set(ids.filter(id => productId.test(id)))].map(id => ({ owner, kind, id, at }))
    if (!next.length) return
    const old = state.entries.filter(item => item.owner === owner && item.kind === kind
      && !next.some(itemToAdd => itemToAdd.id === item.id))
    const other = state.entries.filter(item => item.owner !== owner || item.kind !== kind)
    // Also bound the total size on a shared device.
    const entries = [...[...next, ...old].slice(0, limits[kind]), ...other].slice(0, 100)
    try {
      device.write(JSON.stringify({ enabled: true, entries }))
    } catch {
      // Browsing and search must still work when device storage is full.
    }
  }

  function snapshot(): ProductInterests | null {
    const owner = currentOwner()
    const state = read()
    if (!owner || !state.enabled) return null
    const ids = (kind: Signal) => state.entries.filter(item => item.owner === owner && item.kind === kind)
      .slice(0, limits[kind]).map(item => item.id)
    return { owner, viewed: ids('viewed'), searched: ids('searched') }
  }

  return {
    owner: currentOwner,
    enabled: () => read().enabled,
    setEnabled: (enabled: boolean) => device.write(JSON.stringify({ enabled, entries: [] })),
    record,
    snapshot,
  }
}
