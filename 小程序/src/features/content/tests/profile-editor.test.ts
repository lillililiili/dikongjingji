import { compileScript, parse } from '@vue/compiler-sfc'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

import { getBookingAuthContext } from '@/features/inspection/application/service-flow/booking-auth-context'
import * as client from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { setMediaApiBase } from '@/shared/http/business-media'
import * as http from '@/shared/http/public-api-request'
import { readProfile, saveProfile } from '../data/profile-api'
import editorSource from '../presentation/profile/ProfileEditor.vue?raw'

const profile = { nickname: '小夏', bio: '机器人爱好者', avatarUrl: 'https://media.example.org/photo.jpg' }
const endpoint = '/api/v1/content/profile'
const draft = { nickname: ' 小米 ', bio: '  ', photoPath: 'blob:photo', removeAvatar: false }

afterEach(() => {
  setMediaApiBase('')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function uploadStub(...statuses: number[]) {
  vi.spyOn(getBookingAuthContext(), 'getAccessToken').mockReturnValue('account')
  vi.spyOn(http, 'resolvePublicApiUrl').mockResolvedValue('https://api.example.org' + endpoint)
  const uploadFile = vi.fn(({ success }) => {
    const statusCode = statuses.shift()
    success({ statusCode, data: JSON.stringify(statusCode === 200 ? profile : { code: 'CONTENT_PROFILE_BLOCKED' }) })
  })
  vi.stubGlobal('uni', { uploadFile })
  return uploadFile
}

describe('个人资料读写', () => {
  it('用本人身份加载资料，开发头像地址跟随当前 API', async () => {
    const filename = '11111111-1111-1111-1111-111111111111.jpg'
    setMediaApiBase('http://127.0.0.1:8080')
    const send = vi.spyOn(http, 'publicRequest').mockResolvedValue({ ...profile, avatarUrl: 'https://media.dev.localhost/ops-media/' + filename })
    expect(await readProfile('account')).toEqual({ ...profile, avatarUrl: 'http://127.0.0.1:8080/api/v1/dev-media/ops/covers/' + filename })
    expect(send).toHaveBeenCalledWith({ url: endpoint, method: 'GET', headers: { Authorization: 'Bearer account' } })
  })

  it.each([false, true])('仅改文字或清空头像使用 PUT，removeAvatar=%s', async removeAvatar => {
    const send = vi.spyOn(http, 'publicRequest').mockResolvedValue({ nickname: null, bio: null, avatarUrl: null })
    await saveProfile('account', { ...draft, photoPath: '', removeAvatar })
    expect(send).toHaveBeenCalledWith({
      url: endpoint, method: 'PUT', headers: { Authorization: 'Bearer account' },
      data: { nickname: '小米', bio: '', removeAvatar },
    })
  })

  it('缺少字段的异常响应不能被当作空资料覆盖', async () => {
    vi.spyOn(http, 'publicRequest').mockResolvedValue({ nickname: null })
    await expect(readProfile('account')).rejects.toMatchObject({ code: 'INVALID_PROFILE' })
  })

  it('文字和头像一起保存，令牌过期后仅重试一次', async () => {
    const upload = uploadStub(401, 200)
    vi.spyOn(client, 'accessTokenAfterUnauthorized').mockImplementation(async () => {
      vi.mocked(getBookingAuthContext().getAccessToken).mockReturnValue('renewed')
      return 'renewed'
    })
    expect(await saveProfile('account', draft)).toEqual(profile)
    expect(upload).toHaveBeenCalledTimes(2)
    expect(upload).toHaveBeenLastCalledWith(expect.objectContaining({
      url: 'https://api.example.org' + endpoint, filePath: 'blob:photo', name: 'file',
      formData: { nickname: '小米', bio: '' }, header: { Authorization: 'Bearer renewed' },
    }))
  })

  it('拒绝跨账号提交，保留后端文案校验错误', async () => {
    const upload = uploadStub(422)
    await expect(saveProfile('other', draft)).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' })
    expect(upload).not.toHaveBeenCalled()
    await expect(saveProfile('account', draft)).rejects.toMatchObject({ status: 422, code: 'CONTENT_PROFILE_BLOCKED' })
  })

  it('登录无法续期时返回 401，等待用户重新登录', async () => {
    const upload = uploadStub(401)
    vi.spyOn(client, 'accessTokenAfterUnauthorized').mockResolvedValue(null)
    await expect(saveProfile('account', draft)).rejects.toMatchObject({ status: 401 })
    expect(upload).toHaveBeenCalledTimes(1)
  })
})

import {
  MP_MEDIA_PERMISSION_DENIED,
  MpMediaError,
  chooseMpImages,
  formatMpMediaErrorMessage,
} from '@/shared/platform/media'

function editor() {
  const { descriptor } = parse(editorSource, { filename: 'ProfileEditor.vue' })
  const script = compileScript(descriptor, { id: 'profile-editor' })
  const js = transpileModule(script.content, {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText
  const exports: { default?: { setup: (props: unknown, context: unknown) => unknown } } = {}
  const deps: Record<string, unknown> = {
    vue: Vue,
    '@/shared/platform/media': {
      MP_MEDIA_PERMISSION_DENIED,
      MpMediaError,
      chooseMpImages,
      formatMpMediaErrorMessage,
    },
    '@/shared/platform/navigation': { openMpSetting: () => false, setMpUnloadAlert: () => false },
  }
  new Function('exports', 'require', js)(exports, (name: string) => deps[name] ?? {})
  const emit = vi.fn()
  const props = Vue.reactive({ profile, pending: false, error: '' })
  const page = exports.default?.setup(props, { emit, expose: vi.fn() }) as {
    nickname: Vue.Ref<string>; bio: Vue.Ref<string>; photo: Vue.Ref<string>; photoError: Vue.Ref<string>
    problem: Vue.Ref<string>; choose(): void; submit(): void; remove(): void
  }
  return { page, emit, props }
}

describe('编辑资料', () => {
  it('选图仅预览，未保存时不上传，移除头像和清空资料一起提交', async () => {
    const { page, emit } = editor()
    const chooseImage = vi.fn(({ success }) => success({ tempFilePaths: 'blob:selected', tempFiles: { size: 128, type: 'image/png' } }))
    vi.stubGlobal('uni', { chooseImage })
    expect(page.photo.value).toBe(profile.avatarUrl)
    page.choose()
    await Promise.resolve()
    expect(page.photo.value).toBe('blob:selected')
    expect(emit).toHaveBeenCalledWith('edit')
    expect(emit).not.toHaveBeenCalledWith('save', expect.anything())
    page.remove()
    page.nickname.value = ''
    page.bio.value = ''
    page.submit()
    expect(emit).toHaveBeenCalledWith('save', { nickname: '', bio: '', photoPath: '', removeAvatar: true })
  })

  it('不替换超大图片和格式错误的文件，按字符计数，保存中不重复提交', async () => {
    const { page, emit, props } = editor()
    const chooseImage = vi.fn(({ success }) => success({ tempFilePaths: ['blob:bad'], tempFiles: [{ size: 5 * 1024 * 1024 + 1 }] }))
    vi.stubGlobal('uni', { chooseImage })
    page.choose()
    await Promise.resolve()
    expect(page.photoError.value).toMatch(/5 MB/)
    chooseImage.mockImplementation(({ success }) => success({ tempFilePaths: ['blob:bad'], tempFiles: [{ type: 'image/gif' }] }))
    page.choose()
    await Promise.resolve()
    expect(page.photoError.value).toMatch(/JPG/)
    expect(page.photo.value).toBe(profile.avatarUrl)
    page.nickname.value = '😄'.repeat(21)
    expect(page.problem.value).toMatch(/20/)
    page.submit()
    page.nickname.value = '😄'.repeat(20)
    page.bio.value = '哈'.repeat(101)
    expect(page.problem.value).toMatch(/100/)
    page.submit()
    page.bio.value = '哈'.repeat(100)
    props.pending = true
    page.submit()
    expect(emit).not.toHaveBeenCalled()
    props.pending = false
    page.submit()
    expect(emit).toHaveBeenCalledTimes(1)
  })
})
