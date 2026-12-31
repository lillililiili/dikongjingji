import type { VenueSession, VenueSessionStatus } from './experience'

export function venueSessionStatus(session: VenueSession, now = Date.now()): VenueSessionStatus {
  if (session.status !== 'OPEN') return session.status
  if (!(Date.parse(session.startsAt) > now)) return 'ENDED'
  return session.seatsLeft > 0 ? 'OPEN' : 'FULL'
}
