import {
  AFTERSALE_IMAGES_PER_SLOT,
  AFTERSALE_KINDS,
  type AftersaleEligibility,
  type AftersaleImageSlot,
  type AftersaleKind,
  type AftersaleReason,
  type ApplyAftersaleInput,
  type ApplyAftersaleLineInput,
} from '../domain/aftersale'
import { AFTERSALE_REASON_LABELS, AFTERSALE_UNAVAILABLE_LABELS } from './aftersale-view'
import { createTradeKey } from './trade-keys'

/**
 * 申请售后页（画板 AftersaleApply）：能选哪类、哪个原因都由服务端的 eligibility 给出，
 * 页面只把不能选的灰掉、写上原因。
 */

export interface AftersaleKindChoice {
  kind: AftersaleKind
  title: string
  sub: string
  available: boolean
}

const KIND_TITLES: Record<AftersaleKind, string> = {
  REFUND_ONLY: '仅退款（未发货）',
  RETURN_REFUND: '退货退款',
}

const KIND_SUBS: Record<AftersaleKind, string> = {
  REFUND_ONLY: '商品还没发货，申请后全额原路退回',
  RETURN_REFUND: '寄回商品，商家确认收货后退款',
}

// 画板的顺序：仅退款在前，退货退款在后。服务端没给的一类不列。
export function kindChoices(eligibility: AftersaleEligibility): AftersaleKindChoice[] {
  return AFTERSALE_KINDS.flatMap((kind) => {
    const option = eligibility.kinds.find((item) => item.kind === kind)
    if (!option) return []
    return [{
      kind,
      title: KIND_TITLES[kind],
      sub: option.available
        ? KIND_SUBS[kind]
        : option.unavailableReason ? AFTERSALE_UNAVAILABLE_LABELS[option.unavailableReason] : '现在不可选',
      available: option.available,
    }]
  })
}

export interface AftersaleReasonChoice {
  reason: AftersaleReason
  label: string
  available: boolean
  // 不能选时的原因。
  note: string | null
}

// 选中那一类的原因。
export function reasonChoices(eligibility: AftersaleEligibility, kind: AftersaleKind | null): AftersaleReasonChoice[] {
  if (!kind) return []
  return eligibility.reasons
    .filter((option) => option.kind === kind)
    .map((option) => ({
      reason: option.reason,
      label: AFTERSALE_REASON_LABELS[option.reason],
      available: option.available,
      note: option.available
        ? null
        : option.unavailableReason ? AFTERSALE_UNAVAILABLE_LABELS[option.unavailableReason] : '现在不可选',
    }))
}

// 一开始选中第一个能选的类型和它第一个能选的原因；都不能选时为 null，提交按钮不可用。
export function initialChoice(eligibility: AftersaleEligibility): { kind: AftersaleKind | null; reason: AftersaleReason | null } {
  const kind = kindChoices(eligibility).find((choice) => choice.available)?.kind ?? null
  return { kind, reason: firstReason(eligibility, kind) }
}

export function firstReason(eligibility: AftersaleEligibility, kind: AftersaleKind | null): AftersaleReason | null {
  return reasonChoices(eligibility, kind).find((choice) => choice.available)?.reason ?? null
}

export function canChooseReason(eligibility: AftersaleEligibility, kind: AftersaleKind | null, reason: AftersaleReason): boolean {
  return reasonChoices(eligibility, kind).some((choice) => choice.reason === reason && choice.available)
}

// 若剩余可退金额低于全部剩余件数的货款（说明此前已发生过直接部分退款），按剩余可退金额能覆盖的件数预填，切断默认满选。
export function initialReturnQuantities(eligibility: AftersaleEligibility): Record<string, number> {
  const result: Record<string, number> = {}
  const totalReturnableGoodsMinor = eligibility.lines.reduce(
    (sum, line) => sum + Math.max(0, line.returnableQuantity) * line.unitAmountMinor,
    0,
  )
  if (eligibility.maxRefundMinor >= totalReturnableGoodsMinor || eligibility.maxRefundMinor <= 0) {
    for (const line of eligibility.lines) {
      result[line.lineId] = Math.max(0, line.returnableQuantity)
    }
    return result
  }
  let budget = eligibility.maxRefundMinor
  let anyPicked = false
  for (const line of eligibility.lines) {
    const maxQty = Math.max(0, line.returnableQuantity)
    if (maxQty <= 0) {
      result[line.lineId] = 0
      continue
    }
    const affordable = line.unitAmountMinor > 0
      ? Math.min(maxQty, Math.floor(budget / line.unitAmountMinor))
      : maxQty
    result[line.lineId] = affordable
    budget -= affordable * line.unitAmountMinor
    if (affordable > 0) anyPicked = true
  }
  if (!anyPicked) {
    const firstReturnable = eligibility.lines.find((line) => line.returnableQuantity > 0)
    if (firstReturnable) result[firstReturnable.lineId] = 1
  }
  return result
}

// 整笔订单剩余可退件数大于 1 时，退货退款展示按商品行加减退货件数；仅 1 件时直接退这 1 件。
export function canAdjustReturnQuantities(eligibility: AftersaleEligibility, kind: AftersaleKind | null): boolean {
  if (kind !== 'RETURN_REFUND') return false
  const totalReturnable = eligibility.lines.reduce((sum, line) => sum + Math.max(0, line.returnableQuantity), 0)
  return totalReturnable > 1
}

export function selectedReturnLines(
  eligibility: AftersaleEligibility,
  quantities?: Readonly<Record<string, number>>,
): ApplyAftersaleLineInput[] {
  const selected: ApplyAftersaleLineInput[] = []
  for (const line of eligibility.lines) {
    const maxQty = Math.max(0, line.returnableQuantity)
    if (maxQty <= 0) continue
    const raw = quantities ? (quantities[line.lineId] ?? maxQty) : maxQty
    const qty = Math.min(maxQty, Math.max(0, Math.trunc(raw)))
    if (qty > 0) {
      selected.push({ lineId: line.lineId, quantity: qty })
    }
  }
  return selected
}

// 申请金额：仅退款取全部可退金额（含未发出的运费）；已发货退货退款统一按所选商品货款（件数 × 单价）计算且不超过 maxRefundMinor。
export function applyAmountMinor(
  eligibility: AftersaleEligibility,
  kind?: AftersaleKind | null,
  quantities?: Readonly<Record<string, number>>,
): number {
  if (!kind || kind === 'REFUND_ONLY' || eligibility.lines.length === 0) {
    return eligibility.maxRefundMinor
  }
  const selected = selectedReturnLines(eligibility, quantities)
  const totalSelected = selected.reduce((sum, item) => sum + item.quantity, 0)
  if (totalSelected <= 0) return 0
  const byId = new Map(eligibility.lines.map((line) => [line.lineId, line]))
  const selectedGoodsMinor = selected.reduce(
    (sum, item) => sum + (byId.get(item.lineId)?.unitAmountMinor ?? 0) * item.quantity,
    0,
  )
  return Math.min(eligibility.maxRefundMinor, selectedGoodsMinor)
}

export interface UploadedEvidence {
  imageId: string
  slot: AftersaleImageSlot
  // 本地文件，上传前后都能直接显示，不用再带令牌读回来。
  localPath: string
}

export function slotCount(images: readonly UploadedEvidence[], slot: AftersaleImageSlot): number {
  return images.filter((image) => image.slot === slot).length
}

export function slotRoom(images: readonly UploadedEvidence[], slot: AftersaleImageSlot): number {
  return Math.max(0, AFTERSALE_IMAGES_PER_SLOT - slotCount(images, slot))
}

export function canSubmitApplication(input: {
  eligibility: AftersaleEligibility
  kind: AftersaleKind | null
  reason: AftersaleReason | null
  uploading: boolean
  quantities?: Readonly<Record<string, number>>
}): boolean {
  if (!input.kind || !input.reason || input.uploading) return false
  const kindOk = input.eligibility.kinds.some((option) => option.kind === input.kind && option.available)
  const amount = applyAmountMinor(input.eligibility, input.kind, input.quantities)
  return kindOk && canChooseReason(input.eligibility, input.kind, input.reason) && amount > 0
}

export function applicationInput(input: {
  kind: AftersaleKind
  reason: AftersaleReason
  description: string
  images: readonly UploadedEvidence[]
  eligibility?: AftersaleEligibility
  quantities?: Readonly<Record<string, number>>
}): ApplyAftersaleInput {
  if (input.kind === 'RETURN_REFUND' && input.eligibility) {
    const returnLines = selectedReturnLines(input.eligibility, input.quantities)
    return {
      kind: input.kind,
      reason: input.reason,
      description: input.description.trim(),
      requestedMinor: applyAmountMinor(input.eligibility, input.kind, input.quantities),
      imageIds: input.images.map((image) => image.imageId),
      returnLines,
    }
  }
  return {
    kind: input.kind,
    reason: input.reason,
    description: input.description.trim(),
    // 不传是还能退的全部；仅退款也只能全部。
    requestedMinor: null,
    imageIds: input.images.map((image) => image.imageId),
  }
}

/**
 * 同一份内容用同一个 Idempotency-Key：网络断了再点一次提交，服务端认出是同一张单；
 * 换了类型、原因、描述、退货件数或图片就是另一份申请，换新键。
 */
export function createApplyKeyHolder(createKey: () => string = createTradeKey) {
  let signature: string | null = null
  let key = ''
  return {
    keyFor(orderId: string, input: ApplyAftersaleInput): string {
      const linesPart = input.returnLines
        ? input.returnLines.map((line) => `${line.lineId}:${line.quantity}`).join(',')
        : ''
      const next = [orderId, input.kind, input.reason, input.description, String(input.requestedMinor), input.imageIds.join(','), linesPart].join('|')
      if (next !== signature) {
        signature = next
        key = createKey()
      }
      return key
    },
  }
}
