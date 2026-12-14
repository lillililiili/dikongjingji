import type { ApiClient } from '@/core/http/api-client'

export interface PilotProfile {
  id: string
  displayName: string
  mobile: string
  licenseType: string | null
  licenseNumber: string | null
  licenseValidUntil: string | null
  status: 'ACTIVE' | 'DISABLED'
  certified: boolean
  version: number
}

export type PilotDetails = Pick<PilotProfile, 'displayName' | 'licenseType' | 'licenseNumber' | 'licenseValidUntil'>
export interface VisitPilot {
  visitId: string
  pilotId: string | null
  pilotName: string | null
  certified: boolean
  version: number
}

const pilots = '/api/v1/provider/pilots'
const order = (id: string) => '/api/v1/provider/inspection/service-orders/' + encodeURIComponent(id)

export function createPilotApi(http: ApiClient) {
  return {
    list: () => http.get<{ items: PilotProfile[] }>(pilots),
    create: (draft: PilotDetails & { mobile: string }, key: string) =>
      http.post<{ pilot: PilotProfile, initialPassword: string | null }>(pilots, draft, { idempotencyKey: key }),
    resetPassword: (pilot: PilotProfile, key: string) =>
      http.post<{ pilot: PilotProfile, initialPassword: string | null }>(pilots + '/' + encodeURIComponent(pilot.id) + '/reset-password',
        undefined, { ifMatch: pilot.version, idempotencyKey: key }),
    edit: (pilot: PilotProfile, draft: PilotDetails, key: string) =>
      http.put<PilotProfile>(pilots + '/' + encodeURIComponent(pilot.id), draft, { ifMatch: pilot.version, idempotencyKey: key }),
    status: (pilot: PilotProfile, status: PilotProfile['status'], key: string) =>
      http.put<PilotProfile>(pilots + '/' + encodeURIComponent(pilot.id) + '/status', { status }, { ifMatch: pilot.version, idempotencyKey: key }),
    remove: (pilot: PilotProfile, key: string) =>
      http.delete<void>(pilots + '/' + encodeURIComponent(pilot.id), { ifMatch: pilot.version, idempotencyKey: key }),
    assignments: (orderId: string) => http.get<{ items: VisitPilot[] }>(order(orderId) + '/visit-pilots'),
    assign: (orderId: string, visit: VisitPilot, pilotId: string, key: string) =>
      http.put<VisitPilot>(order(orderId) + '/visits/' + encodeURIComponent(visit.visitId) + '/pilot', { pilotId },
        { ifMatch: visit.version, idempotencyKey: key }),
    recall: (orderId: string, visit: VisitPilot, key: string) =>
      http.delete<VisitPilot>(order(orderId) + '/visits/' + encodeURIComponent(visit.visitId) + '/pilot',
        { ifMatch: visit.version, idempotencyKey: key }),
  }
}
