import { isMessageTargetType, type MessageTarget } from '../domain/message'

// The pass-through payload of a push (notification contract, GetuiPushGateway.payload):
// {"targetType":"TRADE_ORDER","targetId":"<uuid>","targetSubId":null,"category":"TRADE_LOGISTICS"}.
// It carries the same stable ids as the in-app message, never contact details. The vendor may hand it
// over as the JSON string or already parsed; anything else, or a target this version does not know, is null.
export function pushPayloadTarget(payload: unknown): MessageTarget | null {
  let value: unknown = payload
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const type = record.targetType
  const id = record.targetId
  const subId = record.targetSubId
  if (typeof type !== 'string' || !isMessageTargetType(type)) return null
  if (typeof id !== 'string' || id.trim() === '') return null
  return { type, id: id.trim(), subId: typeof subId === 'string' && subId.trim() !== '' ? subId.trim() : null }
}
