export interface ProductInterests {
  owner: string
  viewed: string[]
  searched: string[]
  engaged: string[]
  skipped: string[]
}

const limits = { viewed: 20, searched: 12, engaged: 12 }
const skippedLimit = 20
const fatigueThreshold = 4
type Signal = keyof typeof limits
interface Entry { owner: string; kind: Signal; id: string; at: number }
interface Exposure { owner: string; id: string; count: number; at: number }
interface State { enabled: boolean; entries: Entry[]; exposures: Exposure[] }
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

  function persist(state: State): void {
    try {
      device.write(JSON.stringify(state))
    } catch {
      // Browsing and search must still work when device storage is full.
    }
  }

  function read(): State {
    try {
      const raw = device.read()
      if (!raw) return { enabled: true, entries: [], exposures: [] }
      const parsed = JSON.parse(raw) as Partial<State>
      if (parsed.enabled !== true || !Array.isArray(parsed.entries)) {
        return { enabled: false, entries: [], exposures: [] }
      }
      const now = device.now()
      const validTime = (at: unknown): at is number => typeof at === 'number'
        && Number.isFinite(at) && at <= now && now - at < retention
      const entries = parsed.entries.filter((entry): entry is Entry => Boolean(entry)
        && typeof entry.owner === 'string'
        && (entry.kind === 'viewed' || entry.kind === 'searched' || entry.kind === 'engaged')
        && productId.test(entry.id) && validTime(entry.at))
      const rawExposures = Array.isArray(parsed.exposures) ? parsed.exposures : []
      const exposures = rawExposures.filter((item): item is Exposure => Boolean(item)
        && typeof item.owner === 'string' && productId.test(item.id)
        && typeof item.count === 'number' && Number.isInteger(item.count) && item.count > 0
        && validTime(item.at))
      if (entries.length !== parsed.entries.length || exposures.length !== rawExposures.length) {
        persist({ enabled: true, entries, exposures })
      }
      return { enabled: true, entries, exposures }
    } catch {
      return { enabled: false, entries: [], exposures: [] }
    }
  }

  function record(owner: string | null, kind: Signal, ids: string[]): void {
    if (!owner || currentOwner() !== owner || !ids.length) return
    const state = read()
    if (!state.enabled) return
    const at = device.now()
    const validIds = [...new Set(ids.filter(id => productId.test(id)))]
    if (!validIds.length) return
    const next = validIds.map(id => ({ owner, kind, id, at }))
    const old = state.entries.filter(item => item.owner === owner && item.kind === kind
      && !validIds.includes(item.id))
    const other = state.entries.filter(item => item.owner !== owner || item.kind !== kind)
    // Positive engagement immediately clears any unclicked exposure fatigue for the same item.
    const exposures = state.exposures.filter(item => item.owner !== owner || !validIds.includes(item.id))
    // Also bound the total size on a shared device.
    const entries = [...[...next, ...old].slice(0, limits[kind]), ...other].slice(0, 120)
    persist({ enabled: true, entries, exposures })
  }

  function expose(owner: string | null, ids: string[]): void {
    if (!owner || currentOwner() !== owner || !ids.length) return
    const state = read()
    if (!state.enabled) return
    const validIds = [...new Set(ids.filter(id => productId.test(id)))]
    if (!validIds.length) return
    const at = device.now()
    const previous = new Map(state.exposures.filter(item => item.owner === owner).map(item => [item.id, item]))
    const updated = validIds.map(id => ({
      owner,
      id,
      count: Math.min(99, (previous.get(id)?.count ?? 0) + 1),
      at,
    }))
    const untouched = state.exposures.filter(item => item.owner === owner && !validIds.includes(item.id))
    const other = state.exposures.filter(item => item.owner !== owner)
    const exposures = [...[...updated, ...untouched].slice(0, 40), ...other].slice(0, 120)
    persist({ enabled: true, entries: state.entries, exposures })
  }

  function clearSkipped(owner: string | null, ids: string[]): void {
    if (!owner || currentOwner() !== owner || !ids.length) return
    const state = read()
    if (!state.enabled) return
    const validIds = new Set(ids.filter(id => productId.test(id)))
    if (!validIds.size) return
    const exposures = state.exposures.filter(item => item.owner !== owner || !validIds.has(item.id))
    if (exposures.length !== state.exposures.length) {
      persist({ enabled: true, entries: state.entries, exposures })
    }
  }

  function snapshot(): ProductInterests | null {
    const owner = currentOwner()
    const state = read()
    if (!owner || !state.enabled) return null
    const ids = (kind: Signal) => state.entries.filter(item => item.owner === owner && item.kind === kind)
      .slice(0, limits[kind]).map(item => item.id)
    const skipped = state.exposures
      .filter(item => item.owner === owner && item.count >= fatigueThreshold)
      .slice(0, skippedLimit)
      .map(item => item.id)
    return { owner, viewed: ids('viewed'), searched: ids('searched'), engaged: ids('engaged'), skipped }
  }

  return {
    owner: currentOwner,
    enabled: () => read().enabled,
    setEnabled: (enabled: boolean) => device.write(JSON.stringify({ enabled, entries: [], exposures: [] })),
    record,
    expose,
    clearSkipped,
    snapshot,
  }
}
