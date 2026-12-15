import { readProcurementBuyer } from '@/features/account/data/procurement-buyer'
import {
  DEMAND_DELIVERABLE_LABELS,
  type Demand,
  type DemandCounts,
  type DemandDraftInput,
  type DemandPage,
  type DemandProvider,
  type DemandPublisher,
  type DemandQuote,
  type DemandQuoteLine,
  type DemandQuoteList,
  type DemandQuoteSort,
  type DemandStatus,
  type DemandType,
} from '../domain/demand'

type DemandRequest = <T>(input: {
  url: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  data?: unknown
  headers?: Record<string, string>
}) => Promise<T>

// The server sends every field; a missing one reads the same as null.
type Nullable<T> = { [K in keyof T]?: T[K] | null }
type DemandDto = Nullable<Demand> & Pick<Demand, 'demandId' | 'status' | 'type' | 'title' | 'version'>
type DemandQuoteDto = Nullable<Omit<DemandQuote, 'lines'>> & Pick<DemandQuote, 'quoteId' | 'version' | 'status' | 'amountMinor'> & {
  lines?: Array<Nullable<DemandQuoteLine>> | null
}

interface DemandPageDto {
  total: number
  hasMore: boolean
  items: DemandDto[]
}

interface DemandQuoteListDto {
  demandId: string
  demandStatus: DemandStatus
  demandVersion: number
  sort: DemandQuoteSort
  items: DemandQuoteDto[]
}

export interface DemandApi {
  // The active purchasing identity applies to new demands. Existing drafts carry their own publisher.
  loadPublisher(accessToken: string): Promise<DemandPublisher>
  create(accessToken: string, idempotencyKey: string, input: DemandDraftInput, submit: boolean): Promise<Demand>
  updateDraft(accessToken: string, demandId: string, input: DemandDraftInput): Promise<Demand>
  submit(accessToken: string, demandId: string, version?: number): Promise<Demand>
  list(accessToken: string, status: DemandStatus | null, page: number, size: number, serviceInquiry?: boolean): Promise<DemandPage>
  read(accessToken: string, demandId: string): Promise<Demand>
  cancel(accessToken: string, demandId: string): Promise<Demand>
  deleteDraft(accessToken: string, demandId: string): Promise<void>
  listQuotes(accessToken: string, demandId: string, sort: DemandQuoteSort): Promise<DemandQuoteList>
  // `demandVersion` is the version the quotes were read with; it goes out as If-Match.
  choose(accessToken: string, demandId: string, demandVersion: number, quoteId: string, quoteVersion: number): Promise<Demand>
  listProviders(accessToken: string, cityCode: string, type: DemandType): Promise<DemandProvider[]>
  // The numbers on the list's tabs (1.3.0).
  counts(accessToken: string): Promise<DemandCounts>
}

// Every call carries the access token it was given; a rejected token comes back to the page as an
// error (status 401) and the page decides where the user goes.
export function createDemandApi(request: DemandRequest): DemandApi {
  const auth = (accessToken: string) => ({ Authorization: `Bearer ${accessToken}` })
  const demandUrl = (demandId: string) => `/api/v1/demands/${encodeURIComponent(demandId)}`

  return {
    async loadPublisher(accessToken) {
      const { kind, organizationName } = await readProcurementBuyer(request, accessToken)
      return { kind, organizationName }
    },
    async create(accessToken, idempotencyKey, input, submit) {
      return toDemand(await request<DemandDto>({
        url: '/api/v1/demands',
        method: 'POST',
        data: { ...toRequestBody(input), submit },
        headers: { ...auth(accessToken), 'Idempotency-Key': idempotencyKey },
      }))
    },
    async updateDraft(accessToken, demandId, input) {
      return toDemand(await request<DemandDto>({
        url: demandUrl(demandId),
        method: 'PUT',
        data: toRequestBody(input),
        headers: auth(accessToken),
      }))
    },
    async submit(accessToken, demandId, version) {
      return toDemand(await request<DemandDto>({
        url: `${demandUrl(demandId)}/submit`,
        method: 'POST',
        headers: version === undefined ? auth(accessToken) : { ...auth(accessToken), 'If-Match': `"${version}"` },
      }))
    },
    async list(accessToken, status, page, size, serviceInquiry) {
      const audience = serviceInquiry === undefined ? '' : `serviceInquiry=${serviceInquiry}&`
      const filter = status ? `status=${status}&` : ''
      const dto = await request<DemandPageDto>({
        url: `/api/v1/demands?${filter}${audience}page=${page}&size=${size}`,
        method: 'GET',
        headers: auth(accessToken),
      })
      return { total: dto.total, hasMore: Boolean(dto.hasMore), items: dto.items.map(toDemand) }
    },
    async read(accessToken, demandId) {
      return toDemand(await request<DemandDto>({ url: demandUrl(demandId), method: 'GET', headers: auth(accessToken) }))
    },
    async cancel(accessToken, demandId) {
      return toDemand(await request<DemandDto>({
        url: `${demandUrl(demandId)}/cancel`,
        method: 'POST',
        headers: auth(accessToken),
      }))
    },
    async deleteDraft(accessToken, demandId) {
      await request<unknown>({ url: demandUrl(demandId), method: 'DELETE', headers: auth(accessToken) })
    },
    async listQuotes(accessToken, demandId, sort) {
      const dto = await request<DemandQuoteListDto>({
        url: `${demandUrl(demandId)}/quotes?sort=${sort}`,
        method: 'GET',
        headers: auth(accessToken),
      })
      return {
        demandId: dto.demandId,
        demandStatus: dto.demandStatus,
        demandVersion: dto.demandVersion,
        sort: dto.sort,
        items: dto.items.map(toDemandQuote),
      }
    },
    async choose(accessToken, demandId, demandVersion, quoteId, quoteVersion) {
      return toDemand(await request<DemandDto>({
        url: `${demandUrl(demandId)}/choice`,
        method: 'POST',
        data: { quoteId, quoteVersion },
        // The ETag of a demand is its version in quotes.
        headers: { ...auth(accessToken), 'If-Match': `"${demandVersion}"` },
      }))
    },
    async listProviders(accessToken, cityCode, type) {
      const dto = await request<{ items: Nullable<DemandProvider>[] }>({
        url: `/api/v1/demand-providers?cityCode=${encodeURIComponent(cityCode)}&type=${type}`,
        method: 'GET',
        headers: auth(accessToken),
      })
      return dto.items.map(toDemandProvider)
    },
    async counts(accessToken) {
      const dto = await request<Nullable<DemandCounts>>({ url: '/api/v1/demand-counts', method: 'GET', headers: auth(accessToken) })
      return {
        total: dto.total ?? 0,
        draft: dto.draft ?? 0,
        serviceInquiries: dto.serviceInquiries ?? 0,
        open: dto.open ?? 0,
        quoted: dto.quoted ?? 0,
        chosen: dto.chosen ?? 0,
        closed: dto.closed ?? 0,
      }
    },
  }
}

// Empty text goes out as null: a draft may leave anything but the type blank.
function toRequestBody(input: DemandDraftInput) {
  const text = (value: string | null) => (value?.trim() ? value.trim() : null)
  return {
    type: input.type,
    ...(input.serviceMethod ? { serviceMethod: input.serviceMethod } : {}),
    ...(input.sourceServiceId ? { sourceServiceId: input.sourceServiceId } : {}),
    ...(input.clearSourceService ? { clearSourceService: true } : {}),
    cityCode: input.cityCode,
    address: text(input.address),
    ...(input.longitude != null && input.latitude != null ? { longitude: input.longitude, latitude: input.latitude } : {}),
    scope: text(input.scope),
    dueDate: input.dueDate,
    budgetMinMinor: input.budgetMinMinor,
    budgetMaxMinor: input.budgetMaxMinor,
    deliverables: input.deliverables,
    note: text(input.note),
    quoteScope: input.quoteScope,
    invitedProviderIds: input.quoteScope === 'INVITE' ? input.invitedProviderIds : [],
  }
}

function toDemandProvider(dto: Nullable<DemandProvider>): DemandProvider {
  return {
    providerId: dto.providerId ?? '',
    name: dto.name ?? '',
    certificationLabel: dto.certificationLabel ?? null,
    description: dto.description ?? null,
    // Only an explicit true shows 资质已审核.
    qualificationReviewed: dto.qualificationReviewed === true,
  }
}

export function toDemand(dto: DemandDto): Demand {
  return {
    demandId: dto.demandId,
    sourceService: dto.sourceService ?? null,
    status: dto.status,
    closeReason: dto.closeReason ?? null,
    type: dto.type,
    serviceMethod: dto.serviceMethod ?? null,
    title: dto.title,
    publisher: {
      kind: dto.publisher?.kind ?? 'PERSONAL',
      organizationName: dto.publisher?.organizationName ?? null,
    },
    cityCode: dto.cityCode ?? null,
    cityName: dto.cityName ?? null,
    address: dto.address ?? null,
    longitude: dto.longitude ?? null,
    latitude: dto.latitude ?? null,
    scope: dto.scope ?? null,
    dueDate: dto.dueDate ?? null,
    budgetMinMinor: dto.budgetMinMinor ?? null,
    budgetMaxMinor: dto.budgetMaxMinor ?? null,
    deliverables: (dto.deliverables ?? []).map((item) => ({
      code: item.code,
      label: item.label || DEMAND_DELIVERABLE_LABELS[item.code] || item.code,
    })),
    note: dto.note ?? null,
    quoteScope: dto.quoteScope ?? 'MATCH',
    invitedProviders: (dto.invitedProviders ?? []).map(toDemandProvider),
    submittedAt: dto.submittedAt ?? null,
    quoteDeadline: dto.quoteDeadline ?? null,
    quotingOpen: Boolean(dto.quotingOpen),
    quoteCount: dto.quoteCount ?? 0,
    chosen: dto.chosen
      ? {
          quoteId: dto.chosen.quoteId,
          quoteVersion: dto.chosen.quoteVersion,
          providerName: dto.chosen.providerName,
          amountMinor: dto.chosen.amountMinor,
          chosenAt: dto.chosen.chosenAt,
        }
      : null,
    serviceOrderId: dto.serviceOrderId?.trim() || null,
    inspectionReservationId: dto.inspectionReservationId?.trim() || null,
    editable: Boolean(dto.editable),
    cancellable: Boolean(dto.cancellable),
    deletable: Boolean(dto.deletable),
    createdAt: dto.createdAt ?? '',
    updatedAt: dto.updatedAt ?? '',
    version: dto.version,
  }
}

export function toDemandQuote(dto: DemandQuoteDto): DemandQuote {
  return {
    quoteId: dto.quoteId,
    provider: {
      providerId: dto.provider?.providerId ?? '',
      name: dto.provider?.name ?? '',
      certificationLabel: dto.provider?.certificationLabel ?? null,
      qualificationReviewed: dto.provider?.qualificationReviewed === true,
    },
    version: dto.version,
    status: dto.status,
    amountMinor: dto.amountMinor,
    serviceMethod: dto.serviceMethod ?? null,
    method: dto.method ?? '',
    schedule: dto.schedule ?? '',
    durationDays: dto.durationDays ?? 0,
    deliverables: dto.deliverables ?? '',
    validUntil: dto.validUntil ?? '',
    submittedAt: dto.submittedAt ?? '',
    revisedAt: dto.revisedAt ?? '',
    choosable: Boolean(dto.choosable),
    lines: (dto.lines ?? []).map((line) => ({
      name: line.name ?? '',
      quantity: line.quantity ?? null,
      unit: line.unit?.trim() || null,
      unitAmountMinor: line.unitAmountMinor ?? null,
      amountMinor: line.amountMinor ?? 0,
    })),
    // Blank text reads as not said, so the page leaves the row out instead of drawing an empty cell.
    team: dto.team?.trim() || null,
    nightWork: dto.nightWork?.trim() || null,
    reportHours: dto.reportHours ?? null,
    archiveDays: dto.archiveDays ?? null,
    firstVisitDate: dto.firstVisitDate ?? null,
  }
}
