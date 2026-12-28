import { getBookingAuthContext, sameBookingAccountToken } from '@/features/inspection/application/service-flow/booking-auth-context'
import { accessTokenAfterUnauthorized } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { resolveBusinessMediaUrl } from '@/shared/http/business-media'
import { prepareUploadPhoto } from '@/shared/platform/upload-photo'
import { ApiRequestError, publicRequest, resolvePublicApiUrl } from '@/shared/http/public-api-request'

const path = '/api/v1/content/profile'

export interface UserProfile {
  nickname: string | null
  bio: string | null
  avatarUrl: string | null
}

export interface ProfileDraft {
  nickname: string
  bio: string
  removeAvatar: boolean
  photoPath: string
}

function toProfile(data: unknown): UserProfile {
  const fields = data as Partial<UserProfile> | null
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)
      || [fields.nickname, fields.bio, fields.avatarUrl].some(value => value !== null && typeof value !== 'string')) {
    throw new ApiRequestError('无法读取个人资料', 0, 'INVALID_PROFILE')
  }
  return {
    nickname: fields.nickname?.trim() || null,
    bio: fields.bio?.trim() || null,
    avatarUrl: resolveBusinessMediaUrl(fields.avatarUrl),
  }
}

function headers(token: string) {
  return { Authorization: 'Bearer ' + token }
}

export async function readProfile(accessToken: string): Promise<UserProfile> {
  return toProfile(await publicRequest<UserProfile>({ url: path, method: 'GET', headers: headers(accessToken) }))
}

export async function saveProfile(accessToken: string, draft: ProfileDraft): Promise<UserProfile> {
  const fields = { nickname: draft.nickname.trim(), bio: draft.bio.trim() }
  if (!draft.photoPath) {
    return toProfile(await publicRequest<UserProfile>({
      url: path, method: 'PUT', headers: headers(accessToken), data: { ...fields, removeAvatar: draft.removeAvatar },
    }))
  }

  // 换头像和资料共用一次提交，选图或取消编辑时不会上传照片。
  const url = await resolvePublicApiUrl(path)
  const photo = await prepareUploadPhoto({ path: draft.photoPath, size: 0 }, 'avatar')
  const upload = (token: string) => new Promise<unknown>((resolve, reject) => {
    const current = getBookingAuthContext().getAccessToken()
    if (!sameBookingAccountToken(token, current)) {
      reject(new ApiRequestError('登录账号已变更', 409, 'AUTH_SESSION_CHANGED'))
      return
    }
    uni.uploadFile({
      url,
      name: 'file',
      filePath: photo.path,
      formData: fields,
      header: headers(token),
      timeout: 45000,
      success({ statusCode, data }) {
        let response: { code?: string } | null
        try {
          response = typeof data === 'string' ? JSON.parse(data) : data
        } catch {
          response = null
        }
        if (statusCode < 200 || statusCode >= 300) {
          reject(new ApiRequestError('头像上传失败', statusCode, response?.code ?? null))
        } else {
          resolve(response)
        }
      },
      fail: () => reject(new ApiRequestError('头像上传失败', 0, 'NETWORK_ERROR')),
    })
  })

  try {
    return toProfile(await upload(accessToken))
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) throw error
    const renewed = await accessTokenAfterUnauthorized(accessToken)
    if (!renewed) throw error
    return toProfile(await upload(renewed))
  }
}
