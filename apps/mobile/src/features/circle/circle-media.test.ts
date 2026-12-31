import { effectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { identityBlocked, identityVersion } from './circle-api'
import { useMedia } from './circle-media'

const { session, renew, recheck } = vi.hoisted(() => ({
  session: { token: 'owner.old' }, renew: vi.fn(), recheck: vi.fn(),
}))
vi.mock('../inspection/data/service-flow/uni-booking-http-client', () => ({
  resolveInspectionApiRequestUrl: async (path: string) => 'https://api.test' + path,
  accessTokenAfterUnauthorized: renew,
}))
vi.mock('./circle-api', async () => {
  const { ref } = await import('vue')
  const version = ref(0)
  return {
    base: '/api/v1/circle/', canWrite: true, chatEnabled: true, identityBlocked: ref(false), identityVersion: version,
    token: () => session.token, handleGrantError: vi.fn(), recheckIdentity: recheck,
    headers: (token: string) => ({ Authorization: 'Bearer ' + token, 'X-Circle-Identity': 'PILOT', 'X-Circle-Grant': 'grant' }),
    assertOwner: (token: string, expected: number) => {
      if (version.value !== expected || token.split('.')[0] !== session.token.split('.')[0]) throw new Error('账号已切换')
    },
  }
})

const photo = '/api/v1/circle/media/9ee58424-457e-4933-983f-96c97ccc45b3'
const next = photo.slice(0, -1) + '4'
const abort = vi.fn()
const get = vi.fn((_input: UniNamespace.DownloadFileOption) => ({ abort }))
const pick = vi.fn((_input: UniNamespace.ChooseImageOptions) => {})
const upload = vi.fn((_input: UniNamespace.UploadFileOption) => {})
const preview = vi.fn()
const close = vi.fn()
const revoke = vi.fn()
const remove = vi.fn()
const reply = (at: number, statusCode: number, tempFilePath: string) =>
  get.mock.calls[at][0].success!({ statusCode, tempFilePath })

let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  vi.clearAllMocks()
  session.token = 'owner.old'
  identityBlocked.value = false
  vi.stubGlobal('uni', {
    downloadFile: get, chooseImage: pick, uploadFile: upload, previewImage: preview, closePreviewImage: close,
    showLoading: vi.fn(), hideLoading: vi.fn(),
  })
  vi.stubGlobal('URL', { revokeObjectURL: revoke })
  vi.stubGlobal('plus', {
    io: { resolveLocalFileSystemURL: (_: string, callback: (file: object) => void) => callback({ isFile: true, remove }) },
  })
  scope = effectScope()
})
afterEach(() => { scope.stop(); vi.unstubAllGlobals() })

describe('圈内私有媒体', () => {
  it('只续期一次，保留原身份及授权头，第二次 401 不再重试', async () => {
    renew.mockImplementation(async () => (session.token = 'owner.new'))
    const state = scope.run(useMedia)!
    state.media(photo, true)
    await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
    reply(0, 401, 'blob:reject')
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    expect(renew).toHaveBeenCalledWith('owner.old')
    expect(get.mock.calls[1][0]).toMatchObject({
      url: 'https://api.test' + photo,
      header: { Authorization: 'Bearer owner.new', 'X-Circle-Identity': 'PILOT', 'X-Circle-Grant': 'grant' },
    })
    reply(1, 401, 'blob:reject-again')
    await vi.waitFor(() => expect(state.failures.value).toBe(true))
    expect(renew).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledTimes(2)
    expect(state.media(photo, true)).toBe('')
  })

  it('续期成功后能查看，403 复核发现解除关联时关闭预览、清空其他缓存', async () => {
    renew.mockImplementation(async () => (session.token = 'owner.new'))
    recheck.mockImplementation(async () => { identityVersion.value++; return false })
    const state = scope.run(useMedia)!
    state.media(photo, true)
    await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
    reply(0, 401, '')
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    reply(1, 200, 'blob:accepted')
    await vi.waitFor(() => expect(state.media(photo, true)).toBe('blob:accepted'))
    state.photo(photo)
    expect(preview).toHaveBeenCalledOnce()
    state.media(next, true)
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(3))
    reply(2, 403, 'blob:forbidden')
    await vi.waitFor(() => expect(recheck).toHaveBeenCalledOnce())
    expect(close).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledWith('blob:accepted')
    expect(revoke).toHaveBeenCalledWith('blob:forbidden')
    expect(state.media(photo, true)).toBe('')
    state.photo(photo)
    expect(preview).toHaveBeenCalledOnce()
  })

  it('遮罩生效即关闭预览，终止下载，晚到的临时结果也释放', async () => {
    const state = scope.run(useMedia)!
    state.media(photo, true)
    state.media(next, true)
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    reply(0, 200, '_doc/uniapp_temp_1/download/temp.jpg')
    await vi.waitFor(() => expect(state.media(photo, true)).toContain('temp.jpg'))
    state.photo(photo)
    identityBlocked.value = true
    expect(close).toHaveBeenCalledOnce()
    expect(remove).toHaveBeenCalledOnce()
    expect(abort).toHaveBeenCalledOnce()
    expect(state.media(photo, true)).toBe('')
    reply(1, 200, 'blob:late')
    await vi.waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:late'))
    expect(state.media(next, true)).toBe('')
  })

  it('续期期间切换账号不以新身份续传旧请求', async () => {
    renew.mockImplementation(async () => (session.token = 'other.new'))
    const state = scope.run(useMedia)!
    state.media(photo, true)
    await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
    reply(0, 401, '')
    await vi.waitFor(() => expect(state.failures.value).toBe(true))
    expect(get).toHaveBeenCalledOnce()
  })

  it('相册返回时身份已改变即停止上传，原相册文件始终保留', async () => {
    const state = scope.run(useMedia)!
    const pending = state.chooseMedia(false, 1, true)
    session.token = 'other.new'
    const path = '_doc/uniapp_temp_1/download/original.jpg'
    pick.mock.calls[0][0].success!({ tempFilePaths: [path], tempFiles: [{ path, size: 100 }] })
    await expect(pending).rejects.toThrow('账号已切换')
    await expect(state.chooseMedia()).rejects.toThrow('账号已切换')
    expect(upload).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })
})
