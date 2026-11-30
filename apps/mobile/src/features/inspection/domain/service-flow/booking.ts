export const BOOKING_MAX_ATTACHMENTS = 9
export const BOOKING_AGREEMENT_VERSION = '2026-07'

export interface BookingCodeLabel {
  code: string
  label: string
}

export interface BookingServiceSnapshot {
  serviceId: string
  /** 旧快照可能缺少类目编码。 */
  categoryCode?: string
  categoryName: string
  title: string
  summary: string
  coverImageUrl: string | null
  cityCode: string
  inspectionItems: readonly BookingCodeLabel[]
  priceMode: string
  priceAmountMinor: number | null
  priceUnitLabel: string | null
  priceLabel: string | null
}

export type BookingAttachmentStatus =
  | 'PENDING_UPLOAD'
  | 'UPLOADING'
  | 'SCANNING'
  | 'READY'
  | 'FAILED'

export interface BookingAttachment {
  localId: string
  filePath: string
  originalName: string
  contentType: string
  sizeBytes: number
  sha256: string
  status: BookingAttachmentStatus
  fileId?: string
  idempotencyKey?: string
  errorMessage?: string
}

export type BookingTimeSlotCode =
  | 'MORNING'
  | 'AFTERNOON'
  | 'EVENING'

export interface BookingTimeSelection {
  serviceDate: string
  slotCode: BookingTimeSlotCode
  startTime: string
  endTime: string
}

export function isBookingTimeSelectionWithinDateRange(
  selection: BookingTimeSelection | null,
  firstSelectableDate: string,
  lastSelectableDate: string,
): selection is BookingTimeSelection {
  return !!selection
    && selection.serviceDate >= firstSelectableDate
    && selection.serviceDate <= lastSelectableDate
}

export interface BookingDraft {
  locationAddress: string
  locationLongitude: number | null
  locationLatitude: number | null
  lineLengthKm: string
  preferredServiceTime: BookingTimeSelection | null
  inspectionItemCodes: string[]
  contactName: string
  contactMobile: string
  note: string
  agreementAccepted: boolean
  agreementVersion?: string
  attachments: BookingAttachment[]
}

export interface CreateReservationPayload {
  serviceId: string
  cityCode: string
  location: {
    address: string
    longitude: number | null
    latitude: number | null
  }
  lineLengthMeters: number | null
  preferredServiceDate: string
  preferredTimeSlotCode: BookingTimeSlotCode
  inspectionItemCodes: string[]
  attachmentFileIds: string[]
  note: string | null
  contact: { name: string; mobile: string }
  agreementVersion: string
  agreementAccepted: true
}

export function createEmptyBookingDraft(): BookingDraft {
  return {
    locationAddress: '',
    locationLongitude: null,
    locationLatitude: null,
    lineLengthKm: '',
    preferredServiceTime: null,
    inspectionItemCodes: [],
    contactName: '',
    contactMobile: '',
    note: '',
    agreementAccepted: false,
    attachments: [],
  }
}

export interface BookingLocationSelection {
  address: string
  longitude: number
  latitude: number
}

export function createBookingLocationSelection(input: {
  name?: string
  address?: string
  longitude: number
  latitude: number
}): BookingLocationSelection {
  const name = input.name?.trim() ?? ''
  const address = input.address?.trim() ?? ''
  const displayAddress = !name || address.endsWith(name)
    ? address || name
    : `${address} ${name}`.trim()

  if (
    displayAddress.length < 2
    || !Number.isFinite(input.longitude)
    || input.longitude < -180
    || input.longitude > 180
    || !Number.isFinite(input.latitude)
    || input.latitude < -90
    || input.latitude > 90
  ) {
    throw new Error('INVALID_BOOKING_LOCATION')
  }

  return {
    address: displayAddress.slice(0, 240),
    longitude: input.longitude,
    latitude: input.latitude,
  }
}

// 旧快照沿用原表单。已知类目中，输电线路和燃气、热力管网按长度登记。
export function bookingUsesLineLength(categoryCode?: string): boolean {
  return !categoryCode || ['POWER', 'OIL_GAS', 'THERMAL'].includes(categoryCode)
}

export function validateBookingDraft(
  draft: BookingDraft,
  options: { allowPendingAttachments?: boolean; categoryCode?: string } = {},
): string[] {
  const errors: string[] = []

  if (draft.locationAddress.trim().length < 2) {
    errors.push('请填写巡检地点')
  } else if (!hasValidLocationCoordinates(
    draft.locationLongitude,
    draft.locationLatitude,
  )) {
    errors.push('请重新选择巡检地点')
  }

  if (bookingUsesLineLength(options.categoryCode) && !toLineLengthMeters(draft.lineLengthKm)) {
    errors.push('请填写有效的线路长度')
  }

  if (!draft.preferredServiceTime) {
    errors.push('请选择期望巡检时间')
  }

  if (draft.inspectionItemCodes.length === 0) {
    errors.push('请至少选择一个巡检项目')
  }

  if (!draft.contactName.trim()) {
    errors.push('请填写联系人')
  }

  if (!/^1[3-9]\d{9}$/.test(draft.contactMobile.trim())) {
    errors.push('请填写正确的手机号')
  }

  if (!draft.agreementAccepted) {
    errors.push('请阅读并同意服务协议')
  }

  if (draft.attachments.length > BOOKING_MAX_ATTACHMENTS) {
    errors.push(`附件最多上传 ${BOOKING_MAX_ATTACHMENTS} 个`)
  }

  if (draft.attachments.some((attachment) => attachment.status === 'FAILED')) {
    errors.push('请重试上传失败的附件')
  }

  if (!options.allowPendingAttachments && draft.attachments.some((attachment) => attachment.status !== 'READY')) {
    errors.push('附件正在上传或扫描，请稍后提交')
  }

  return errors
}

export function createReservationPayload(
  service: BookingServiceSnapshot,
  draft: BookingDraft,
): CreateReservationPayload {
  const usesLength = bookingUsesLineLength(service.categoryCode)
  const lineLengthMeters = usesLength ? toLineLengthMeters(draft.lineLengthKm) : null

  if (usesLength && !lineLengthMeters) {
    throw new Error('line length is invalid')
  }

  if (!draft.preferredServiceTime) {
    throw new Error('preferred service time is invalid')
  }

  return {
    serviceId: service.serviceId,
    cityCode: service.cityCode,
    location: {
      address: draft.locationAddress.trim(),
      longitude: draft.locationLongitude,
      latitude: draft.locationLatitude,
    },
    lineLengthMeters,
    preferredServiceDate: draft.preferredServiceTime.serviceDate,
    preferredTimeSlotCode: draft.preferredServiceTime.slotCode,
    inspectionItemCodes: [...new Set(draft.inspectionItemCodes)],
    attachmentFileIds: [],
    note: draft.note.trim() || null,
    contact: {
      name: draft.contactName.trim(),
      mobile: draft.contactMobile.trim(),
    },
    agreementVersion: draft.agreementVersion ?? BOOKING_AGREEMENT_VERSION,
    agreementAccepted: true,
  }
}

export function createBookingIdempotencyKey(
  random: () => string,
): string {
  return random()
}

function toLineLengthMeters(value: string): number | null {
  const kilometres = Number(value.trim())

  if (!Number.isFinite(kilometres) || kilometres <= 0) {
    return null
  }

  const metres = Math.round(kilometres * 1000)
  return metres <= 10_000_000 ? metres : null
}

function hasValidLocationCoordinates(
  longitude: number | null,
  latitude: number | null,
): boolean {
  if (longitude === null || latitude === null) {
    return false
  }
  return (
    Number.isFinite(longitude)
    && longitude >= -180
    && longitude <= 180
    && Number.isFinite(latitude)
    && latitude >= -90
    && latitude <= 90
  )
}
