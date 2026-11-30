import type { BookingDraft, BookingTimeSelection } from '../../domain/service-flow/booking'

// F15: the booking form's input survives a login round trip. The draft lives only on this device
// (uni storage), one at a time, for 30 minutes, and is taken out the first time it is read back.
// Attachments are not kept: they are temporary files of the picker and cannot be re-read later.

export interface BookingDraftStorage {
  read(key: string): string | null
  write(key: string, value: string): void
  remove(key: string): void
}

export type BookingDraftFields = Omit<BookingDraft, 'attachments'>

export interface RestoredBookingDraft {
  fields: BookingDraftFields
  preferredServiceTimeText: string
}

interface StoredBookingDraft extends RestoredBookingDraft {
  serviceId: string
  savedAt: number
}

export const BOOKING_DRAFT_STORAGE_KEY = 'inspection.bookingDraft'
export const BOOKING_DRAFT_TTL_MS = 30 * 60 * 1000

export const uniBookingDraftStorage: BookingDraftStorage = {
  read(key) {
    const value = uni.getStorageSync?.(key)
    return typeof value === 'string' && value ? value : null
  },
  write(key, value) {
    uni.setStorageSync(key, value)
  },
  remove(key) {
    uni.removeStorageSync?.(key)
  },
}

export function saveBookingDraft(
  storage: BookingDraftStorage,
  serviceId: string,
  draft: BookingDraft,
  preferredServiceTimeText: string,
  now: number = Date.now(),
): void {
  const { attachments: _attachments, ...fields } = draft
  if (!serviceId.trim() || !hasBookingInput(fields)) return
  const stored: StoredBookingDraft = {
    serviceId: serviceId.trim(),
    savedAt: now,
    fields,
    preferredServiceTimeText,
  }
  try {
    storage.write(BOOKING_DRAFT_STORAGE_KEY, JSON.stringify(stored))
  } catch {
    // Storage full or blocked: the form simply starts empty after the login.
  }
}

/** The draft saved for this service, removed from storage as it is read; null when there is none left. */
export function takeBookingDraft(
  storage: BookingDraftStorage,
  serviceId: string,
  now: number = Date.now(),
): RestoredBookingDraft | null {
  const raw = storage.read(BOOKING_DRAFT_STORAGE_KEY)
  if (!raw) return null
  storage.remove(BOOKING_DRAFT_STORAGE_KEY)
  try {
    const stored = JSON.parse(raw) as Partial<StoredBookingDraft>
    if (stored.serviceId !== serviceId.trim()
      || typeof stored.savedAt !== 'number'
      || now - stored.savedAt > BOOKING_DRAFT_TTL_MS
      || !stored.fields) {
      return null
    }
    return {
      fields: normalizeFields(stored.fields),
      preferredServiceTimeText: typeof stored.preferredServiceTimeText === 'string' ? stored.preferredServiceTimeText : '',
    }
  } catch {
    return null
  }
}

export function hasBookingInput(fields: BookingDraftFields): boolean {
  return Boolean(fields.locationAddress.trim()
    || fields.lineLengthKm.trim()
    || fields.preferredServiceTime
    || fields.inspectionItemCodes.length
    || fields.contactName.trim()
    || fields.contactMobile.trim()
    || fields.note.trim())
}

function normalizeFields(fields: Partial<BookingDraftFields>): BookingDraftFields {
  return {
    locationAddress: typeof fields.locationAddress === 'string' ? fields.locationAddress : '',
    locationLongitude: typeof fields.locationLongitude === 'number' ? fields.locationLongitude : null,
    locationLatitude: typeof fields.locationLatitude === 'number' ? fields.locationLatitude : null,
    lineLengthKm: typeof fields.lineLengthKm === 'string' ? fields.lineLengthKm : '',
    preferredServiceTime: isTimeSelection(fields.preferredServiceTime) ? fields.preferredServiceTime : null,
    inspectionItemCodes: Array.isArray(fields.inspectionItemCodes)
      ? fields.inspectionItemCodes.filter((code): code is string => typeof code === 'string')
      : [],
    contactName: typeof fields.contactName === 'string' ? fields.contactName : '',
    contactMobile: typeof fields.contactMobile === 'string' ? fields.contactMobile : '',
    note: typeof fields.note === 'string' ? fields.note : '',
    agreementAccepted: fields.agreementAccepted === true,
  }
}

function isTimeSelection(value: unknown): value is BookingTimeSelection {
  if (!value || typeof value !== 'object') return false
  const selection = value as Record<string, unknown>
  return typeof selection.serviceDate === 'string'
    && typeof selection.slotCode === 'string'
    && typeof selection.startTime === 'string'
    && typeof selection.endTime === 'string'
}
