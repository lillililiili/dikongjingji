import { newIdempotencyKey, type ApiClient } from '@/core/http/api-client'
import type { MapPoint } from '@/core/ops/ops-common'
import type { Page } from '@/core/ui/use-paged-list'

// 契约 contracts/openapi-ops-venue.yaml 1.0.0：场馆与设备。

export type VenueStatus = 'PUBLISHED' | 'OFFLINE'
export type VenueItemStatus = 'ACTIVE' | 'DISABLED'
export type VenueSessionStatus = 'ACTIVE' | 'STOPPED' | 'CANCELLED'
export type DeviceCategory = 'ROBOT' | 'DRONE' | 'PARTS'
export type TrialMode = 'ACCOMPANIED_TRIAL' | 'DISPLAY_ONLY'
export type Weekday = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY'
export type VenuePublishField = 'coverUrl' | 'openingHours' | 'projects' | 'sessions'

export const VENUE_STATUS_OPTIONS: ReadonlyArray<{ value: VenueStatus, label: string, tag: 'info' | 'success' | 'warning' }> = [
  { value: 'PUBLISHED', label: '已上线', tag: 'success' },
  { value: 'OFFLINE', label: '未上线', tag: 'info' },
]

export const SESSION_STATUS_OPTIONS: ReadonlyArray<{ value: VenueSessionStatus, label: string, tag: 'success' | 'warning' | 'info' }> = [
  { value: 'ACTIVE', label: '在售', tag: 'success' },
  { value: 'STOPPED', label: '停售', tag: 'warning' },
  { value: 'CANCELLED', label: '已取消', tag: 'info' },
]

export const DEVICE_CATEGORY_OPTIONS: ReadonlyArray<{ value: DeviceCategory, label: string }> = [
  { value: 'ROBOT', label: '机器人' },
  { value: 'PARTS', label: '配件' },
  { value: 'DRONE', label: '无人机' },
]

export const TRIAL_MODE_OPTIONS: ReadonlyArray<{ value: TrialMode, label: string }> = [
  { value: 'ACCOMPANIED_TRIAL', label: '工作人员陪同试用' },
  { value: 'DISPLAY_ONLY', label: '只展示' },
]

/** 上线前必填项的中文（后端 details.missing 的键）。 */
export const PUBLISH_FIELD_LABELS: Readonly<Record<VenuePublishField, string>> = {
  coverUrl: '封面',
  openingHours: '营业时间',
  projects: '至少一个启用的项目',
  sessions: '至少一场没开始的在售场次',
}

export function venueStatus(status: VenueStatus) {
  return VENUE_STATUS_OPTIONS.find((option) => option.value === status) ?? { value: status, label: '未知状态', tag: 'info' as const }
}

export function sessionStatus(status: VenueSessionStatus) {
  return SESSION_STATUS_OPTIONS.find((option) => option.value === status) ?? SESSION_STATUS_OPTIONS[0]!
}

export function deviceCategoryLabel(category: DeviceCategory): string {
  return DEVICE_CATEGORY_OPTIONS.find((option) => option.value === category)?.label ?? category
}

export function trialModeLabel(mode: TrialMode): string {
  return TRIAL_MODE_OPTIONS.find((option) => option.value === mode)?.label ?? mode
}

export interface OpsVenueSummary {
  venueId: string
  name: string
  cityCode: string
  operatorId: string
  operatorName: string
  status: VenueStatus
  sortOrder: number
  projectCount: number
  upcomingSessionCount: number
  deletable: boolean
  updatedAt: string
  version: number
}

export interface OpsVenueInfoItem {
  label: string
  content: string
}

export interface OpsVenueProject {
  projectId: string
  name: string
  coverUrl: string | null
  durationMinutes: number
  priceAmountMinor: number
  minAge: number | null
  capacity: number
  limitNote: string | null
  sortOrder: number
  status: VenueItemStatus
  upcomingSessionCount: number
  nextSessionAt: string | null
  version: number
}

export interface OpsVenueDevice {
  deviceId: string
  category: DeviceCategory
  name: string
  summary: string | null
  imageUrl: string | null
  trialMode: TrialMode
  productId: string | null
  sortOrder: number
  status: VenueItemStatus
  version: number
}

export interface OpsVenueDetail {
  venueId: string
  name: string
  operatorId: string
  operatorName: string
  cityCode: string
  cityName: string | null
  coverUrl: string | null
  address: string
  locationName?: string | null
  arrivalNote?: string | null
  meetingPoint?: MapPoint | null
  phone: string | null
  opensAt: string | null
  closesAt: string | null
  closedNote: string | null
  openingNote: string | null
  /** 1.1.0：首页场馆卡的项目摘要，没填为 null（App 用前三个项目名）。 */
  projectSummary: string | null
  checkinOpensMinutes: number
  lateEntryMinutes: number | null
  sortOrder: number
  status: VenueStatus
  publishedAt: string | null
  infoItems: OpsVenueInfoItem[]
  projects: OpsVenueProject[]
  devices: OpsVenueDevice[]
  publishMissing: VenuePublishField[]
  updatedAt: string
  version: number
}

export interface OpsVenueSession {
  sessionId: string
  projectId: string
  startsAt: string
  endsAt: string
  capacity: number
  bookedCount: number
  activeBookingCount: number
  status: VenueSessionStatus
  version: number
}

export interface OpsVenueSessionsGenerated {
  createdCount: number
  skippedExistingCount: number
  skippedPastCount: number
}

export interface VenueDraft {
  operatorId: string
  name: string
  cityCode: string
  coverUrl: string
  address: string
  locationName: string
  arrivalNote: string
  meetingPoint: MapPoint | null
  phone: string
  opensAt: string
  closesAt: string
  closedNote: string
  projectSummary: string
  checkinOpensMinutes: number
  /** 空表示到场次结束都能入场。 */
  lateEntryMinutes: number | null
  sortOrder: number
  infoItems: OpsVenueInfoItem[]
}

export interface ProjectDraft {
  name: string
  coverUrl?: string
  durationMinutes: number
  priceAmountMinor: number
  minAge: number | null
  capacity: number
  limitNote: string
  sortOrder: number
}

export interface DeviceDraft {
  category: DeviceCategory
  name: string
  summary: string
  imageUrl: string
  trialMode: TrialMode
  productId: string
  sortOrder: number
}

export interface SessionTemplate {
  fromDate: string
  toDate: string
  weekdays: Weekday[]
  startTimes: string[]
  /** 空取项目每场人数。 */
  capacity: number | null
}

export interface VenueSessionDraft {
  /** 北京时间 “YYYY-MM-DD HH:mm” 或 ISO 时间戳。 */
  startsAt: string
  endsAt: string
  capacity: number
}

export interface NewVenueProject {
  project: ProjectDraft
  sessionPlans: SessionTemplate[]
  sessions?: VenueSessionDraft[]
}

export interface VenueContents {
  projects: NewVenueProject[]
  devices: DeviceDraft[]
}

export interface VenueFilters {
  keyword: string
  cityCode: string
  status: VenueStatus | ''
}

const blank = (value: string): string | null => (value.trim() === '' ? null : value.trim())

/** 表单 → 请求体：空白当作没填（null），信息条目去掉空行。 */
export function venueBody(draft: VenueDraft, version: number | null) {
  return {
    operatorId: blank(draft.operatorId),
    name: draft.name.trim(),
    cityCode: draft.cityCode,
    coverUrl: blank(draft.coverUrl),
    address: draft.address.trim(),
    locationName: draft.locationName.trim(),
    arrivalNote: draft.arrivalNote.trim(),
    meetingPoint: draft.meetingPoint,
    phone: blank(draft.phone),
    opensAt: blank(draft.opensAt),
    closesAt: blank(draft.closesAt),
    closedNote: blank(draft.closedNote),
    projectSummary: blank(draft.projectSummary),
    checkinOpensMinutes: draft.checkinOpensMinutes,
    lateEntryMinutes: draft.lateEntryMinutes,
    sortOrder: draft.sortOrder,
    infoItems: draft.infoItems
      .map((item) => ({ label: item.label.trim(), content: item.content.trim() }))
      .filter((item) => item.label !== '' || item.content !== ''),
    version,
  }
}

export function projectBody(draft: ProjectDraft, version: number | null) {
  return {
    name: draft.name.trim(),
    coverUrl: blank(draft.coverUrl ?? ''),
    durationMinutes: draft.durationMinutes,
    priceAmountMinor: draft.priceAmountMinor,
    minAge: draft.minAge,
    capacity: draft.capacity,
    limitNote: blank(draft.limitNote),
    sortOrder: draft.sortOrder,
    version,
  }
}

export function deviceBody(draft: DeviceDraft, version: number | null) {
  return {
    category: draft.category,
    name: draft.name.trim(),
    summary: blank(draft.summary),
    imageUrl: blank(draft.imageUrl),
    trialMode: draft.trialMode,
    productId: blank(draft.productId),
    sortOrder: draft.sortOrder,
    version,
  }
}

function toBeijingIso(value: string): string {
  const trimmed = value.trim()
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/.exec(trimmed)
  return match ? `${match[1]}T${match[2]}:00+08:00` : trimmed
}

export function sessionBody(draft: VenueSessionDraft, version: number | null) {
  return {
    startsAt: toBeijingIso(draft.startsAt),
    endsAt: toBeijingIso(draft.endsAt),
    capacity: draft.capacity,
    version,
  }
}

export const OPS_VENUE_BASE = '/api/v1/ops/venues'
export const PROVIDER_VENUE_BASE = '/api/v1/provider/venues'

export function createVenueApi(http: ApiClient, base: string = OPS_VENUE_BASE) {
  const one = (id: string) => `${base}/${encodeURIComponent(id)}`
  return {
    list(filters: VenueFilters, page: number, size: number): Promise<Page<OpsVenueSummary>> {
      return http.get<Page<OpsVenueSummary>>(base, {
        keyword: filters.keyword.trim(),
        cityCode: filters.cityCode,
        status: filters.status,
        page,
        size,
      })
    },
    get(venueId: string): Promise<OpsVenueDetail> {
      return http.get<OpsVenueDetail>(one(venueId))
    },
    create(draft: VenueDraft, idempotencyKey: string, contents: VenueContents): Promise<OpsVenueDetail> {
      return http.post<OpsVenueDetail>(base, {
        ...venueBody(draft, null),
        projects: contents.projects.map(({ project, sessionPlans, sessions }) => ({
          project: projectBody(project, null),
          sessionPlans,
          ...(sessions && sessions.length > 0 ? { sessions: sessions.map((item) => sessionBody(item, null)) } : {}),
        })),
        devices: contents.devices.map((device) => deviceBody(device, null)),
      }, { idempotencyKey })
    },
    update(venueId: string, draft: VenueDraft, version: number): Promise<OpsVenueDetail> {
      return http.put<OpsVenueDetail>(one(venueId), venueBody(draft, version))
    },
    publish(venueId: string, version: number, note: string): Promise<OpsVenueDetail> {
      return http.post<OpsVenueDetail>(`${one(venueId)}/publish`, { version, note: blank(note) })
    },
    remove(venueId: string, version: number): Promise<void> {
      return http.delete<void>(one(venueId), { query: { version } })
    },
    offline(venueId: string, version: number, note: string): Promise<OpsVenueDetail> {
      return http.post<OpsVenueDetail>(`${one(venueId)}/offline`, { version, note: blank(note) })
    },
    createProject(venueId: string, draft: ProjectDraft, idempotencyKey: string = newIdempotencyKey()):
    Promise<OpsVenueDetail> {
      return http.post<OpsVenueDetail>(`${one(venueId)}/projects`, projectBody(draft, null), { idempotencyKey })
    },
    updateProject(venueId: string, projectId: string, draft: ProjectDraft, version: number): Promise<OpsVenueDetail> {
      return http.put<OpsVenueDetail>(`${one(venueId)}/projects/${encodeURIComponent(projectId)}`,
        projectBody(draft, version))
    },
    projectStatus(venueId: string, projectId: string, status: VenueItemStatus, version: number):
    Promise<OpsVenueDetail> {
      return http.put<OpsVenueDetail>(`${one(venueId)}/projects/${encodeURIComponent(projectId)}/status`,
        { status, version })
    },
    removeProject(venueId: string, projectId: string, version: number): Promise<OpsVenueDetail> {
      return http.delete<OpsVenueDetail>(`${one(venueId)}/projects/${encodeURIComponent(projectId)}`,
        { query: { version } })
    },
    sessions(venueId: string, projectId: string, from: string, to: string): Promise<OpsVenueSession[]> {
      return http.get<OpsVenueSession[]>(`${one(venueId)}/projects/${encodeURIComponent(projectId)}/sessions`,
        { from, to })
    },
    createSession(venueId: string, projectId: string, draft: VenueSessionDraft): Promise<OpsVenueSession> {
      return http.post<OpsVenueSession>(`${one(venueId)}/projects/${encodeURIComponent(projectId)}/sessions`,
        sessionBody(draft, null))
    },
    updateSession(venueId: string, sessionId: string, draft: VenueSessionDraft, version: number): Promise<OpsVenueSession> {
      return http.put<OpsVenueSession>(`${one(venueId)}/sessions/${encodeURIComponent(sessionId)}`,
        sessionBody(draft, version))
    },
    generateSessions(venueId: string, projectId: string, template: SessionTemplate):
    Promise<OpsVenueSessionsGenerated> {
      return http.post<OpsVenueSessionsGenerated>(
        `${one(venueId)}/projects/${encodeURIComponent(projectId)}/sessions/generate`, template)
    },
    changeSession(venueId: string, sessionId: string, action: 'stop-sale' | 'resume-sale' | 'cancel', version: number):
    Promise<OpsVenueSession> {
      return http.post<OpsVenueSession>(`${one(venueId)}/sessions/${encodeURIComponent(sessionId)}/${action}`,
        { version })
    },
    createDevice(venueId: string, draft: DeviceDraft, idempotencyKey: string = newIdempotencyKey()):
    Promise<OpsVenueDetail> {
      return http.post<OpsVenueDetail>(`${one(venueId)}/devices`, deviceBody(draft, null), { idempotencyKey })
    },
    updateDevice(venueId: string, deviceId: string, draft: DeviceDraft, version: number): Promise<OpsVenueDetail> {
      return http.put<OpsVenueDetail>(`${one(venueId)}/devices/${encodeURIComponent(deviceId)}`,
        deviceBody(draft, version))
    },
    deviceStatus(venueId: string, deviceId: string, status: VenueItemStatus, version: number):
    Promise<OpsVenueDetail> {
      return http.put<OpsVenueDetail>(`${one(venueId)}/devices/${encodeURIComponent(deviceId)}/status`,
        { status, version })
    },
    removeDevice(venueId: string, deviceId: string, version: number): Promise<OpsVenueDetail> {
      return http.delete<OpsVenueDetail>(`${one(venueId)}/devices/${encodeURIComponent(deviceId)}`,
        { query: { version } })
    },
  }
}

export type VenueApi = ReturnType<typeof createVenueApi>

export type VenueBookingStatus = 'PENDING_PAYMENT' | 'CONFIRMED' | 'CHECKED_IN' | 'CANCELLED'

export const VENUE_BOOKING_STATUS_OPTIONS: ReadonlyArray<{
  value: VenueBookingStatus
  label: string
  tag: 'warning' | 'primary' | 'success' | 'info'
}> = [
  { value: 'PENDING_PAYMENT', label: '待付款', tag: 'warning' },
  { value: 'CONFIRMED', label: '待到馆', tag: 'primary' },
  { value: 'CHECKED_IN', label: '已核销', tag: 'success' },
  { value: 'CANCELLED', label: '已取消', tag: 'info' },
]

export function venueBookingStatusOption(status: string) {
  return VENUE_BOOKING_STATUS_OPTIONS.find((item) => item.value === status)
    ?? { value: status, label: status, tag: 'info' as const }
}

export interface ProviderVenueBookingItem {
  bookingId: string
  code: string
  status: VenueBookingStatus | string
  people: number
  amountMinor: number
  venueId: string
  venueName: string
  projectId: string
  projectName: string
  sessionId: string
  startsAt: string
  endsAt: string
  participants: string[]
  checkedInAt: string | null
  cancelledAt: string | null
  createdAt: string
}

export interface VenueBookingFilters {
  venueId: string
  status: VenueBookingStatus | ''
  keyword: string
}

export function createProviderVenueBookingApi(http: ApiClient) {
  return {
    list(filters: VenueBookingFilters, page: number, size: number): Promise<Page<ProviderVenueBookingItem>> {
      return http.get<Page<ProviderVenueBookingItem>>('/api/v1/provider/venue-bookings', {
        venueId: filters.venueId,
        status: filters.status,
        keyword: filters.keyword.trim(),
        page,
        size,
      })
    },
  }
}
