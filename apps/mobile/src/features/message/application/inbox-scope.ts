import type { InboxScope } from '../data/message-api'

export interface InboxCitySources {
  /** The shared current city, once a page has resolved or chosen one. */
  currentCityCode(): string | null
  /** The last city picked by hand, for a person who chooses the home city manually. */
  previousCityCode(): string | null
  /** The build's default city. */
  defaultCityCode(): string | null
}

/**
 * The inbox the 消息 tab and its badge read. The shared current city is empty until the home page has
 * resolved it, so a cold start on the 消息 tab (or from a push) falls back the way the home page
 * does without a location: the last city picked by hand, then the default city. Nothing is kept
 * here: every read asks again, so the next read after the city changes carries the new one. With no
 * city at all only the nationwide announcements are asked for.
 */
export function readInboxScope(systemNotices: boolean, sources: InboxCitySources): InboxScope {
  if (!systemNotices) return { systemNotices, cityCode: null }
  return {
    systemNotices,
    cityCode: sources.currentCityCode() ?? sources.previousCityCode() ?? sources.defaultCityCode(),
  }
}
