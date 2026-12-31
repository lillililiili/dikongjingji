import { onScopeDispose, ref, watch } from 'vue'
import { accessTokenAfterUnauthorized, resolveInspectionApiRequestUrl as resolvePublicApiUrl } from '../inspection/data/service-flow/uni-booking-http-client'
import {
  assertOwner, base, canWrite, chatEnabled, handleGrantError, headers, identityBlocked, identityVersion,
  recheckIdentity, token,
} from './circle-api'

export function circleMediaPath(value: unknown): value is string {
  return typeof value === 'string' && /^\/api\/v1\/circle\/media\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}

function choose(video: boolean, limit: number) {
  return new Promise<string[]>((resolve, reject) => {
    const fail = (e: {errMsg: string}) => /cancel/i.test(e.errMsg)
      ? resolve([]) : reject(new Error('无法打开相册，请检查权限'))
    if (video) {
      uni.chooseVideo({
        sourceType: ['album'], compressed: false, fail,
        success: r => r.size && r.size > 50 * 1024 * 1024
          ? reject(new Error('视频不能超过 50 MB')) : resolve([r.tempFilePath]),
      })
    } else {
      uni.chooseImage({
        count: limit, sizeType: ['original'], sourceType: ['album'], fail,
        success: r => {
          const files = Array.isArray(r.tempFiles) ? r.tempFiles : [r.tempFiles]
          if (files.length > limit) return reject(new Error('本次最多选择 ' + limit + ' 张图片'))
          if (files.some(f => f.size > 5 * 1024 * 1024)) return reject(new Error('图片不能超过 5 MB'))
          resolve(Array.isArray(r.tempFilePaths) ? r.tempFilePaths : [r.tempFilePaths])
        },
      })
    }
  })
}

async function upload(path: string, video: boolean, owner: string, privateMessage: boolean, version: number, check: () => void) {
  const url = await resolvePublicApiUrl(base + (video ? 'media?video=true' : privateMessage ? 'media?privateMessage=true' : 'media'))
  const send = (auth: string) => new Promise<string>((resolve, reject) => {
    check()
    uni.uploadFile({
      url, name: 'file', filePath: path, header: headers(auth), timeout: video ? 300000 : 60000,
      success: ({statusCode, data}) => {
        if (statusCode === 401) return reject(401)
        try {
          const result = typeof data === 'string' ? JSON.parse(data) : data
          handleGrantError(result, version)
          if (statusCode >= 200 && statusCode < 300 && circleMediaPath(result?.url)) resolve(result.url)
          else reject(new Error(result?.message || '上传失败，请重试'))
        } catch { reject(new Error('上传结果无效，请重试')) }
      },
      fail: () => reject(new Error('上传中断，请重试')),
    })
  })
  try {
    return await send(owner)
  } catch (error) {
    if (error !== 401) throw error
    check()
    const renewed = await accessTokenAfterUnauthorized(owner)
    if (!renewed) throw new Error('请重新登录后上传')
    return send(renewed)
  }
}

// 仅清理下载产生的临时文件。相册提供的本地路径可能直接指向原件。
function release(path: string, downloaded = false) {
  // #ifdef H5
  if (path.startsWith('blob:')) URL.revokeObjectURL(path)
  // #endif
  // #ifdef APP-PLUS
  if (downloaded && typeof plus !== 'undefined' && /^_doc\/uniapp_temp_\d+\/download\/[^/\\]+$/.test(path)) {
    plus.io.resolveLocalFileSystemURL(path, file => { if (file.isFile) file.remove() })
  }
  // #endif
}

let previewOwner: symbol | undefined

// Keep only API paths in the edit model. Private previews never put a token in the URL.
export function useMedia() {
  const owner = token()
  const version = identityVersion.value
  const preview = Symbol()
  const paths = ref<Record<string, string>>({})
  const downloads = new Set<string>()
  const tasks = new Set<UniNamespace.DownloadTask>()
  const loading = new Set<string>()
  const failures = ref(false)
  let generation = 0
  let disposed = false
  function check() {
    assertOwner(owner, version)
    if (disposed || identityBlocked.value) throw new Error('请先核验当前身份')
  }
  function reset() {
    generation++
    if (previewOwner === preview) {
      previewOwner = undefined
      uni.closePreviewImage?.({ fail: () => {} })
    }
    for (const task of tasks) task.abort()
    tasks.clear()
    for (const local of Object.values(paths.value)) release(local, downloads.has(local))
    downloads.clear()
    paths.value = {}
    failures.value = false
    loading.clear()
  }
  watch(identityVersion, reset, { flush: 'sync' })
  watch(identityBlocked, blocked => { if (blocked) reset() }, { flush: 'sync' })
  onScopeDispose(() => { disposed = true; reset() })

  async function download(url: string, key: number) {
    check()
    let auth = token()
    for (let attempt = 0; auth && key === generation; attempt++) {
      check()
      const header = headers(auth)
      let task: UniNamespace.DownloadTask | undefined
      const response = await new Promise<UniNamespace.DownloadSuccessData>((resolve, reject) => {
        task = uni.downloadFile({ url, header, timeout: 90000, success: resolve, fail: reject })
        tasks.add(task)
      }).finally(() => { if (task) tasks.delete(task) })
      const { statusCode, tempFilePath } = response
      if (statusCode === 200 && tempFilePath) return tempFilePath
      if (tempFilePath) release(tempFilePath, true)
      if (key !== generation) break
      check()
      if (statusCode === 401 && !attempt) {
        auth = await accessTokenAfterUnauthorized(auth)
        continue
      }
      // downloadFile 的错误响应只有文件路径，不能直接拿到 CIRCLE_GRANT_INVALID。
      if (statusCode === 403) await recheckIdentity()
      break
    }
    throw new Error('请重新加载媒体')
  }

  async function load(path: string, restricted: boolean) {
    const key = generation
    loading.add(path)
    try {
      const url = await resolvePublicApiUrl(path)
      if (generation !== key) return
      const value = restricted ? await download(url, key) : url
      try {
        if (generation !== key) return
        check()
        if (restricted) downloads.add(value)
        paths.value[path] = value
      } finally {
        if (restricted && !downloads.has(value)) release(value, true)
      }
    } catch {
      if (generation === key) failures.value = true
    }
  }
  function media(path: string, restricted = false) {
    if (disposed || identityBlocked.value || version !== identityVersion.value || !circleMediaPath(path)) return ''
    if (!paths.value[path] && !loading.has(path)) void load(path, restricted)
    return paths.value[path] || ''
  }
  function photo(path: string, all: string[] = [path]) {
    try { check() } catch { return }
    if (!paths.value[path]) return
    const urls = all.map(p => paths.value[p]).filter(Boolean)
    previewOwner = preview
    uni.previewImage({ current: paths.value[path], urls })
  }
  async function chooseMedia(video = false, limit = 1, privateMessage = false) {
    check()
    if (!owner || !(privateMessage ? chatEnabled && !video : canWrite)) throw new Error('暂不能上传，请检查登录和发布权限')
    const files = await choose(video, limit)
    if (!files.length) return []
    const result: string[] = []
    try {
      check()
      uni.showLoading({ title: '正在上传', mask: true })
      for (const file of files) {
        check()
        const path = await upload(file, video, token()!, privateMessage, version, check)
        check()
        paths.value[path] = file
        result.push(path)
      }
      return result
    } finally {
      for (const file of files.slice(result.length)) release(file)
      uni.hideLoading()
    }
  }
  return { media, photo, chooseMedia, failures, retryMedia: reset }
}
