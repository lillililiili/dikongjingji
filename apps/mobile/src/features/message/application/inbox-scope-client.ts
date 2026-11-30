import { currentOrDefaultCity } from '../../../shared/city/application/current-or-default-city'
import { createRecentCityStorage } from '../../../shared/city/data/recent-city-storage'
import { useCurrentCityStore } from '../../../shared/city/state/current-city'
import { prefersManualHomeCity } from '../../account/application/onboarding-consent'
import type { InboxScope } from '../data/message-api'
import { readInboxScope } from './inbox-scope'
import { SYSTEM_NOTICE_PREVIEW_ENABLED } from './notice-preview'

function previousCityCode(): string | null {
  // The home page only goes back to the last picked city for a person who chooses it by hand.
  if (!prefersManualHomeCity()) return null
  try {
    const recent = createRecentCityStorage({
      get: (key) => uni.getStorageSync(key),
      set: () => undefined,
    })
    return recent.load()[0]?.code ?? null
  } catch {
    return null
  }
}

/** The inbox scope of this build and the App's current city; see readInboxScope. */
export function currentInboxScope(): InboxScope {
  return readInboxScope(SYSTEM_NOTICE_PREVIEW_ENABLED, {
    currentCityCode: () => useCurrentCityStore().currentCity?.code ?? null,
    previousCityCode,
    defaultCityCode: () => currentOrDefaultCity(null)?.code ?? null,
  })
}
