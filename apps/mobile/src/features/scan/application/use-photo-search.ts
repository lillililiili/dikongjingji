import { onScopeDispose, ref, shallowRef, watch } from 'vue'

import { readPermissionStates } from '@/features/account/application/app-permissions'
import { productInterests } from '@/features/recommend/data/product-interests-client'
import { PhotoSearchFailure, searchProductImage, type PhotoMatches } from '../data/product-image-search'

export type PhotoSource = 'album' | 'camera'
interface Issue { message: string; retry?: boolean; settings?: boolean }

const TOO_LARGE = '照片超过 8 MB，请换一张较小的图片'
const DENIED = '未开启相机权限，可从相册选图或去设置开启'

function searchIssue(error: unknown): Issue {
  const status = error instanceof PhotoSearchFailure ? error.status : 0
  if (status === 413) return { message: TOO_LARGE }
  if ([400, 415, 422].includes(status)) return { message: '无法识别这张图片，请换一张清晰的 JPG 或 PNG 照片' }
  if (status === 429) return { message: '识别次数过多，请稍后重试', retry: true }
  if (status === 0) return { message: '连接失败，请检查网络后重试', retry: true }
  return { message: '商品识别暂不可用，请稍后重试', retry: true }
}

function releasePreview(path: string): void {
  if (path.startsWith('blob:') && typeof URL !== 'undefined') URL.revokeObjectURL?.(path)
}

export function usePhotoSearch(cityCode: () => string | undefined) {
  const path = ref('')
  const loading = ref(false)
  const issue = ref<Issue | null>(null)
  const results = shallowRef<PhotoMatches | null>(null)
  let active: ReturnType<typeof searchProductImage> | undefined
  let selection = 0

  function reset(): void {
    selection++
    active?.abort()
    active = undefined
    loading.value = false
    issue.value = null
    results.value = null
    releasePreview(path.value)
    path.value = ''
  }

  async function search(): Promise<void> {
    const city = cityCode()
    if (!path.value || !city || loading.value) return
    issue.value = null
    loading.value = true
    const owner = productInterests.owner()
    const request = searchProductImage(path.value, city)
    active = request
    try {
      const matches = await request.result
      if (active === request) {
        results.value = matches
        const hitIds = [...matches.same, ...matches.similar].slice(0, 3).map(item => item.productId)
        if (hitIds.length) productInterests.record(owner, 'searched', hitIds)
      }
    } catch (error) {
      if (active === request) issue.value = searchIssue(error)
    } finally {
      if (active === request) {
        active = undefined
        loading.value = false
      }
    }
  }

  function choose(source: PhotoSource, picker?: (options: UniApp.ChooseImageOptions) => void): void {
    if (loading.value) return
    issue.value = null
    const id = ++selection
    if (!cityCode()) { issue.value = { message: '请先回到首页选择城市，再找商品' }; return }
    // 部分 Android 系统首次询问前也返回 denied。用户点拍照时由系统请求权限。
    const options: UniApp.ChooseImageOptions = {
      count: 1, sourceType: [source], sizeType: ['compressed'], extension: ['jpg', 'jpeg', 'png'],
      success(result) {
        const file = Array.isArray(result.tempFiles) ? result.tempFiles[0] : result.tempFiles
        const photo = Array.isArray(result.tempFilePaths) ? result.tempFilePaths[0] : result.tempFilePaths
        if (!photo) return
        if (id !== selection) { releasePreview(photo); return }
        if (file?.size > 8 * 1024 * 1024) {
          issue.value = { message: TOO_LARGE }
        } else if (file && 'type' in file && file.type && !/^image\/(?:jpe?g|png)$/i.test(file.type)) {
          issue.value = { message: '请选择 JPG 或 PNG 格式的照片' }
        }
        if (issue.value) { releasePreview(photo); return }
        path.value = photo
        void search()
      },
      fail(reason) {
        if (id !== selection || /cancel|取消/i.test(reason?.errMsg)) return
        // Android 11 基座从系统相机按返回键时只给出此结果，不能吞掉同码的其他失败。
        if (source === 'camera' && (reason as { code?: number }).code === 11
          && reason.errMsg === 'chooseImage:fail resultCode is wrong' && readPermissionStates().camera === 'on') return
        const denied = /auth|permission|denied|权限/i.test(reason?.errMsg)
          || (source === 'camera' && readPermissionStates().camera === 'off')
        issue.value = {
          message: source === 'album' ? '无法打开照片，请检查相册权限或改用拍照'
            : denied ? DENIED : '无法打开相机，请从相册选择商品照片',
          settings: denied,
        }
      },
    }
    // #ifdef H5
    if (picker) return picker(options)
    // #endif
    uni.chooseImage(options)
  }

  watch(cityCode, reset, { flush: 'sync' })
  onScopeDispose(reset)
  return { path, loading, results, issue, choose, reset, retry: search }
}
