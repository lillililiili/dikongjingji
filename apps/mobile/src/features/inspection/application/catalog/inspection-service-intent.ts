export type ServiceIntentType =
  | 'OPEN_DETAIL'
  | 'CONSULT'
  | 'RESERVE'

export type ServiceIntent =
  | { type: 'OPEN_DETAIL'; serviceId: string }
  | { type: 'CONSULT'; serviceId: string }
  | { type: 'RESERVE'; serviceId: string }

export function createServiceIntent(
  type: ServiceIntentType,
  serviceId: string,
): ServiceIntent {
  const normalizedServiceId = serviceId.trim().slice(0, 64)

  if (!normalizedServiceId) {
    throw new Error('serviceId is required')
  }

  return {
    type,
    serviceId: normalizedServiceId,
  }
}
