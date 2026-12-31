import { type ApiClient, newIdempotencyKey } from '@/core/http/api-client'

export interface Member {
  id: string
  name: string
  realName: string | null
  license: string | null
  active: boolean
}
export interface Crew {
  id: string
  demandId: string
  taskId: string | null
  taskLabel: string
  taskKind: 'DEMAND' | 'FLIGHT' | 'VISIT'
  status: 'WAIT' | 'OK' | 'CHANGE' | 'REVIEW'
  progress: string
  name: string
  label: string
  city: string
  scope: string
  pilot: Member
  candidate: Member | null
  reason: string
  team: string
  count: number
  canEdit: boolean
  rev: number
  history: { text: string; at: string }[]
}
export type Source = { demandId?: string; orderId?: string; reservationId?: string }
export type Action = 'confirm' | 'review' | 'team' | 'propose'
export interface CrewPage { items: Crew[]; choices: Member[]; page: number; total: number; size: number; pendingCount: number }

export function ready(crew: Crew | null): boolean {
  return !crew || (crew.status === 'OK' && crew.pilot.active && crew.canEdit)
}

export function allowed(crew: Crew, action: Action): boolean {
  if (!crew.canEdit || crew.status === 'CHANGE') return false
  switch (action) {
    case 'review': return crew.status === 'WAIT' || crew.status === 'OK'
    case 'propose': return crew.status === 'REVIEW' || crew.status === 'OK'
    case 'confirm': return crew.pilot.active && (crew.status === 'WAIT' || crew.status === 'REVIEW')
    case 'team': return crew.count > 1 && crew.pilot.active && crew.status === 'OK'
  }
}

export function createCrewApi(http: ApiClient) {
  return {
    pending(page: number) {
      return http.get<CrewPage>('/api/v1/crew/list', { page, size: 5, pending: true })
    },
    read(source: Source, page: number) {
      return http.get<CrewPage>('/api/v1/crew/one', { ...source, page, size: 10 })
    },
    act(crew: Crew, action: Action, fields: { team?: string; reason?: string; pilotId?: string }) {
      return http.post<CrewPage>('/api/v1/crew/change', {
        id: crew.id, rev: crew.rev, action, ...fields,
      }, { idempotencyKey: newIdempotencyKey() })
    },
  }
}
