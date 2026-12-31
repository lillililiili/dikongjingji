import type { ActivityCard, ActivityDetail, ActivityEnrollmentStatus, ActivitySession } from './activity'

// Only restrict stale offers. Never promote a closed/full session or create a waitlist.
export function activitySessionStatus(session: ActivitySession, now = Date.now()): ActivityEnrollmentStatus {
  if (session.status !== 'OPEN' && session.status !== 'FULL_WAITLIST') return session.status
  if (Date.parse(session.endsAt ?? session.startsAt) <= now) return 'ENDED'
  if (!(Date.parse(session.startsAt) > now && Date.parse(session.enrollmentClosesAt) > now)) return 'CLOSED'
  if (session.status === 'OPEN' && !(session.seatsLeft > 0)) return 'FULL'
  return session.status
}

export function availableCard(card: ActivityCard, now: number): ActivityCard {
  const next = card.nextSession
  if (!next || !['OPEN', 'FULL_WAITLIST'].includes(card.enrollmentStatus)) return card
  if (!(Date.parse(next.startsAt) > now)) return { ...card, enrollmentStatus: 'CLOSED' }
  return card.enrollmentStatus === 'OPEN' && !(next.seatsLeft > 0)
    ? { ...card, enrollmentStatus: 'FULL' }
    : card
}

export function availableActivity(detail: ActivityDetail, now: number): ActivityDetail {
  const overall = detail.enrollmentStatus
  const sessions = detail.sessions.map(session => {
    let status = activitySessionStatus(session, now)
    if (status === 'OPEN' || status === 'FULL_WAITLIST') {
      if (overall === 'CLOSED' || overall === 'ENDED' || overall === 'FULL') status = overall
      else if (status === 'FULL_WAITLIST' && !detail.waitlistAllowed) status = 'FULL'
      else if (status === 'OPEN' && overall === 'FULL_WAITLIST') status = 'FULL'
    }
    return { ...session, status }
  })
  let enrollmentStatus = overall
  if (overall === 'OPEN' || overall === 'FULL_WAITLIST') {
    if (sessions.some(s => s.status === 'OPEN')) enrollmentStatus = 'OPEN'
    else if (sessions.some(s => s.status === 'FULL_WAITLIST')) enrollmentStatus = 'FULL_WAITLIST'
    else if (sessions.some(s => s.status === 'FULL')) enrollmentStatus = 'FULL'
    else if (sessions.length && sessions.every(s => s.status === 'ENDED')) enrollmentStatus = 'ENDED'
    else enrollmentStatus = 'CLOSED'
  }
  return { ...detail, enrollmentStatus, sessions }
}
