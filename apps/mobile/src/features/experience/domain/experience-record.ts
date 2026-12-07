import type { ExperienceImage, ExperienceType } from './experience'

// Mirrors contracts/openapi-experience.yaml 1.4.0 (S5-4). Statuses are worked out by the server:
// a trial past its minutes reads EXPIRED without anything being written.

export interface ExperienceItemDetail {
  experienceId: string
  type: ExperienceType
  title: string
  summary: string | null
  coverImage: ExperienceImage | null
  loginRequired: boolean
  productId: string | null
  // Only software trials and course previews: how long one trial runs.
  trialMinutes: number | null
  videoUrl?: string | null
}

export type ExperienceRecordStatus = 'COMPLETED' | 'UNFINISHED' | 'ACTIVE' | 'ENDED' | 'EXPIRED'

export interface ExperienceRecordItem {
  experienceId: string
  type: ExperienceType
  title: string
  coverImage: ExperienceImage | null
  productId: string | null
}

export interface ExperienceRecord {
  recordId: string
  experience: ExperienceRecordItem
  status: ExperienceRecordStatus
  startedAt: string
  endedAt: string | null
  expiresAt: string | null
}

export interface ExperienceRecordPage {
  total: number
  hasMore: boolean
  items: ExperienceRecord[]
}

export const EXPERIENCE_RECORD_PAGE_SIZE = 20
