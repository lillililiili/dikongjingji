import { isMessageTargetType, type MessageTarget } from '../domain/message'

// The pass-through payload of a push (notification contract, GetuiPushGateway.payload):
// {"targetType":"TRADE_ORDER","targetId":"<uuid>","targetSubId":null,"messageId":"<uuid>","category":"TRADE_LOGISTICS"}.
// messageId is the in-app message the push was sent for (null for a system notice push).
// It carries the same stable ids as the in-app message, never contact details. The vendor may hand it
// over as the JSON string or already parsed; anything else, or a target this version does not know, is null.
function payloadRecord(payload: unknown): Record<string, unknown> | null {
  let value: unknown = payload
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

/** The in-app message to mark read when the push is tapped; null when the push names none. */
export function pushPayloadMessageId(payload: unknown): string | null {
  const id = payloadRecord(payload)?.messageId
  return typeof id === 'string' && id.trim() !== '' ? id.trim() : null
}

export function pushPayloadTarget(payload: unknown): MessageTarget | null {
  const record = payloadRecord(payload)
  if (!record) return null
  const type = record.targetType
  const id = record.targetId
  const subId = record.targetSubId
  if (typeof type !== 'string' || !isMessageTargetType(type)) return null
  if (typeof id !== 'string' || id.trim() === '') return null
  return { type, id: id.trim(), subId: typeof subId === 'string' && subId.trim() !== '' ? subId.trim() : null }
}
