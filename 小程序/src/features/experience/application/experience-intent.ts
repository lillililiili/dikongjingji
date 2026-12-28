import type { ExperienceType } from '../domain/experience'
import { buildCourseTrialUrl } from '@/features/course/navigation/course-routes'

export type ExperienceIntent =
  | { type: 'OPEN_EXPERIENCE'; experienceId: string; experienceType: ExperienceType }

export type ExperienceIntentResolution =
  | { action: 'NAVIGATE'; url: string }
  | { action: 'HIDE' }

export function resolveExperienceIntent(
  intent: ExperienceIntent,
  previewEnabled: boolean,
): ExperienceIntentResolution {
  if (!previewEnabled || intent.experienceType === 'SOFTWARE_TRIAL') return { action: 'HIDE' }
  const url = intent.experienceType === 'COURSE_TRIAL'
    ? buildCourseTrialUrl({ experienceItemId: intent.experienceId })
    : '/pages/experience/recorded?experienceId=' + encodeURIComponent(intent.experienceId)
  return { action: 'NAVIGATE', url }
}
