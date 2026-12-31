import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import type { Ref } from 'vue'

import { useCurrentCityStore } from '../../../shared/city/state/current-city'
import * as submitReservation from '../application/service-flow/submit-booking-reservation'
import { ApiRequestError } from '../data/service-flow/uni-booking-http-client'
import type { BookingDraft, BookingServiceSnapshot, BookingTimeSelection } from '../domain/service-flow/booking'
import * as bookingDomain from '../domain/service-flow/booking'
import * as inspectionRoutes from '../navigation/inspection-routes'
import * as supportEntry from '../../support/application/support-entry'
import * as supportPreview from '../../support/application/support-preview'
import * as placePreview from '../../place/application/place-preview'
import * as placeRoutes from '../../place/navigation/place-routes'
import * as mapPickResult from '../../place/state/map-pick-result'
import * as settingsRoutes from '../../settings/navigation/settings-routes'
import * as platformPreview from '../../platform/application/platform-preview'
import * as demandView from '../../demand/application/demand-view'
import * as demandRoutes from '../../demand/navigation/demand-routes'
import * as demandPreview from '../../demand/application/demand-preview'
import * as bookingDraftStore from '../application/service-flow/booking-draft-store'
import bookingPageSource from '../presentation/booking/pages/InspectionBookingPage.vue?raw'

interface BookingPageBindings {
  draft: Ref<BookingDraft>
  isTimePickerVisible: Ref<boolean>
  service: Ref<BookingServiceSnapshot | null>
  submitError: Ref<string>
  confirmPreferredTime(selection: BookingTimeSelection, displayText: string): void
  submit(): Promise<void>
}

const SERVICE: BookingServiceSnapshot = {
  serviceId: '33333333-3333-3333-3333-333333333333',
  categoryName: '电力',
  title: '配电网无人机巡检',
  summary: '杆塔巡检',
  coverImageUrl: null,
  cityCode: '370500',
  inspectionItems: [{ code: 'TOWER', label: '杆塔巡检' }],
  priceMode: 'QUOTE_REQUIRED',
  priceAmountMinor: null,
  priceUnitLabel: null,
  priceLabel: null,
}

const TIME: BookingTimeSelection = {
  serviceDate: '2026-11-06',
  slotCode: 'MORNING',
  startTime: '09:00',
  endTime: '12:00',
}

function mountBookingPage(createReservation: () => Promise<{ id: string }>): BookingPageBindings {
  const filename = 'InspectionBookingPage.vue'
  const compiled = compileScript(parse(bookingPageSource, { filename }).descriptor, {
    id: 'inspection-booking-submit-error-test',
  })
  const output = transpileModule(compiled.content, {
    compilerOptions: {
      esModuleInterop: true,
      module: ModuleKind.CommonJS,
      target: ScriptTarget.ES2020,
    },
  }).outputText

  const dependencies: Record<string, unknown> = {
    vue: Vue,
    pinia: { storeToRefs },
    '@dcloudio/uni-app': { onLoad: () => undefined, onShow: () => undefined, onUnload: () => undefined },
    '@/shared/platform/file': { pickMpPdfDocuments: async () => [] },
    '@/shared/platform/media': { MP_MEDIA_PERMISSION_DENIED: 'MP_MEDIA_PERMISSION_DENIED', classifyMpMediaError: (err: unknown) => err, formatMpMediaErrorMessage: () => '' },
    '@/shared/platform/navigation': { openMpSetting: () => false, setMpUnloadAlert: () => false },
    '@/features/support/application/support-entry': supportEntry,
    '@/features/support/application/support-preview': supportPreview,
    '@/features/place/application/place-preview': placePreview,
    '@/features/place/navigation/place-routes': placeRoutes,
    '@/features/place/state/map-pick-result': mapPickResult,
    '@/features/settings/navigation/settings-routes': settingsRoutes,
    '@/features/platform/application/platform-preview': platformPreview,
    '@/features/demand/application/demand-view': demandView,
    '@/features/demand/navigation/demand-routes': demandRoutes,
    '@/features/demand/application/demand-preview': demandPreview,
    '../../../application/service-flow/booking-auth-context': { onBookingAuthenticationRecovery: () => () => undefined },
    '../../../application/service-flow/booking-draft-store': bookingDraftStore,
    '@/shared/city/state/current-city': { useCurrentCityStore },
    '@/uni_modules/inspection-document-picker': {},
    '../../../application/service-flow/submit-booking-reservation': submitReservation,
    '../../../application/service-flow/booking-crypto': {
      createBookingFileHashPort: () => ({}),
      createBookingUuid: () => 'uuid',
    },
    '../../../application/service-flow/booking-attachment-selection': {},
    '../../../data/service-flow/booking-file-access': {},
    '../../../data/service-flow/uni-booking-document-picker': {
      createUniBookingDocumentPicker: () => ({}),
    },
    '../../../data/service-flow/uni-booking-http-client': {
      ApiRequestError,
      inspectionBookingApi: { createReservation },
      platformCityApi: { load: async () => ({ hotCities: [], provinces: [] }) },
      publicRequest: async () => ({}),
    },
    '../../../domain/service-flow/booking': bookingDomain,
    '../../../navigation/inspection-routes': inspectionRoutes,
  }
  const testRequire = (request: string): unknown => {
    if (request.endsWith('.vue')) return { default: {} }
    const dependency = dependencies[request]
    if (!dependency) throw new Error(`Unexpected SFC dependency: ${request}`)
    return dependency
  }

  const testModule: {
    exports: { default?: { setup(props: object, context: object): BookingPageBindings } }
  } = { exports: {} }
  new Function('require', 'module', 'exports', output)(testRequire, testModule, testModule.exports)
  if (!testModule.exports.default) throw new Error('Compiled SFC did not export a component')

  const bindings = testModule.exports.default.setup({}, { expose: () => undefined, emit: () => undefined })
  bindings.service.value = SERVICE
  return bindings
}

function fillDraft(draft: BookingDraft): void {
  draft.locationAddress = '山东省东营市东营区南一路 1 号'
  draft.locationLongitude = 118.5
  draft.locationLatitude = 37.46
  draft.lineLengthKm = '12.5'
  draft.preferredServiceTime = TIME
  draft.inspectionItemCodes = ['TOWER']
  draft.contactName = '测试联系人'
  draft.contactMobile = '13800000000'
}

describe('M04 submit failure message', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('uni', { redirectTo: vi.fn() })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sits in the footer right above the submit button, outside the scrolling form', () => {
    const template = parse(bookingPageSource).descriptor.template?.content ?? ''
    const main = template.slice(template.indexOf('<main'), template.indexOf('</main>'))
    const footer = template.slice(template.indexOf('inspection-booking__footer'))

    expect(main).not.toContain('booking-submit-error')
    expect(footer).not.toContain('booking-agreement')
    expect(footer.indexOf('booking-submit-error')).toBeGreaterThan(-1)
    expect(footer.indexOf('booking-submit-error')).toBeLessThan(footer.indexOf('inspection-booking__submit'))
  })

  it('removes a validation message once that field is fixed, and waits for the next tap', async () => {
    const page = mountBookingPage(async () => ({ id: 'r1' }))

    await page.submit()
    expect(page.submitError.value).toBe('请填写巡检地点')

    page.draft.value.locationAddress = '山东省东营市东营区南一路 1 号'
    page.draft.value.locationLongitude = 118.5
    page.draft.value.locationLatitude = 37.46
    await Vue.nextTick()
    expect(page.submitError.value).toBe('')

    await page.submit()
    expect(page.submitError.value).toBe('请填写有效的线路长度')
  })

  it('keeps a validation message while the user edits some other field', async () => {
    const page = mountBookingPage(async () => ({ id: 'r1' }))

    await page.submit()
    page.draft.value.contactName = '测试联系人'
    await Vue.nextTick()

    expect(page.submitError.value).toBe('请填写巡检地点')
  })

  it('keeps a server failure until the next tap, whatever the user edits', async () => {
    const createReservation = vi.fn()
      .mockRejectedValueOnce(new ApiRequestError('预约信息无效', 422, 'COMMON_INVALID_ARGUMENT'))
      .mockResolvedValueOnce({ id: 'r1' })
    const page = mountBookingPage(createReservation)
    fillDraft(page.draft.value)

    await page.submit()
    page.draft.value.note = '补充说明'
    page.draft.value.contactName = '另一位联系人'
    await Vue.nextTick()
    expect(page.submitError.value).toBe('预约信息无效')

    await page.submit()
    expect(page.submitError.value).toBe('')
    expect(createReservation).toHaveBeenCalledTimes(2)
  })

  it('keeps a server failure when an edit turns the form invalid', async () => {
    const page = mountBookingPage(async () => {
      throw new ApiRequestError('预约信息无效', 422, 'COMMON_INVALID_ARGUMENT')
    })
    fillDraft(page.draft.value)

    await page.submit()
    page.draft.value.contactName = ''
    await Vue.nextTick()

    expect(page.submitError.value).toBe('预约信息无效')
  })

  it.each([
    ['INS_TIME_SLOT_FULL', '该时段刚刚约满，请重新选择'],
    ['INS_TIME_SLOT_TOO_SOON', '该时段需提前1小时预约，请重新选择'],
  ])('%s reopens the time sheet and goes away once a new time is confirmed', async (code, message) => {
    const page = mountBookingPage(async () => {
      throw new ApiRequestError('时段不可用', 409, code)
    })
    fillDraft(page.draft.value)

    await page.submit()
    await Vue.nextTick()
    expect(page.submitError.value).toBe(message)
    expect(page.isTimePickerVisible.value).toBe(true)

    page.confirmPreferredTime(TIME, '11月6日 09:00–12:00')
    await Vue.nextTick()
    expect(page.submitError.value).toBe('')
    expect(page.isTimePickerVisible.value).toBe(false)
  })
})
