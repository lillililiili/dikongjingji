import { businessImage } from '../../../shared/http/business-media'
import type { ExperienceImage } from '../domain/experience'
import type { ExperienceRecord, ExperienceRecordPage } from '../domain/experience-record'

type RecordRequest = <T>(input: {
  url: string
  method: 'GET' | 'POST'
  data?: unknown
  headers?: Record<string, string>
}) => Promise<T>

type RecordDto = Omit<ExperienceRecord, 'experience'> & {
  experience: Omit<ExperienceRecord['experience'], 'coverImage'> & { coverImage?: ExperienceImage | null }
}

interface RecordPageDto {
  total: number
  hasMore: boolean
  items: RecordDto[]
}

export interface ExperienceRecordApi {
  list(
    accessToken: string,
    input: { experienceId?: string | null; page: number; size: number },
  ): Promise<ExperienceRecordPage>
  read(accessToken: string, recordId: string): Promise<ExperienceRecord>
  startTrial(accessToken: string, experienceId: string): Promise<ExperienceRecord>
  endTrial(accessToken: string, recordId: string): Promise<ExperienceRecord>
}

export function isUnauthorizedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const { status, code } = error as { status?: unknown; code?: unknown }
  return status === 401 || code === 'COMMON_UNAUTHORIZED'
}

function toImage(asset: ExperienceImage | null | undefined): ExperienceImage | null {
  return businessImage(asset)
}

export function toExperienceRecord(dto: RecordDto): ExperienceRecord {
  return {
    recordId: dto.recordId,
    experience: {
      experienceId: dto.experience.experienceId,
      type: dto.experience.type,
      title: dto.experience.title,
      coverImage: toImage(dto.experience.coverImage),
      productId: dto.experience.productId ?? null,
    },
    status: dto.status,
    startedAt: dto.startedAt,
    endedAt: dto.endedAt ?? null,
    expiresAt: dto.expiresAt ?? null,
  }
}

// Every call carries the access token it was given; a rejected token comes back to the page as an
// error (status 401) and the page decides where the user goes.
export function createExperienceRecordApi(request: RecordRequest): ExperienceRecordApi {
  const auth = (accessToken: string) => ({ Authorization: `Bearer ${accessToken}` })
  const recordUrl = (recordId: string) => `/api/v1/experience/records/${encodeURIComponent(recordId)}`

  return {
    async list(accessToken, input) {
      const query = [
        ...(input.experienceId ? [`experienceId=${encodeURIComponent(input.experienceId)}`] : []),
        `page=${input.page}`,
        `size=${input.size}`,
      ].join('&')
      const dto = await request<RecordPageDto>({
        url: `/api/v1/experience/records?${query}`,
        method: 'GET',
        headers: auth(accessToken),
      })
      return { total: dto.total, hasMore: dto.hasMore, items: dto.items.map(toExperienceRecord) }
    },
    async read(accessToken, recordId) {
      return toExperienceRecord(await request<RecordDto>({
        url: recordUrl(recordId),
        method: 'GET',
        headers: auth(accessToken),
      }))
    },
    async startTrial(accessToken, experienceId) {
      return toExperienceRecord(await request<RecordDto>({
        url: '/api/v1/experience/trials',
        method: 'POST',
        data: { experienceId },
        headers: auth(accessToken),
      }))
    },
    async endTrial(accessToken, recordId) {
      return toExperienceRecord(await request<RecordDto>({
        url: `${recordUrl(recordId)}/end`,
        method: 'POST',
        headers: auth(accessToken),
      }))
    },
  }
}
