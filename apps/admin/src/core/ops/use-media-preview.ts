import { onBeforeUnmount, ref, watch } from 'vue'
import { http } from '@/core/http'
import { createMediaApi, uploadedFileName, type MediaApi } from './media-api'

/** Uploaded ops media requires the preview endpoint on a development workbench. */
export function useMediaPreview(url: () => string, api?: () => MediaApi | undefined) {
  const source = ref('')
  const failed = ref(false)
  let request = 0
  let objectUrl: string | null = null
  function release() {
    request++
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = null
  }
  watch(url, async value => {
    release()
    const current = request
    failed.value = false
    source.value = ''
    if (!value) return
    const name = uploadedFileName(value)
    if (!name) { source.value = value; return }
    try {
      const { blob } = await (api?.() ?? createMediaApi(http)).preview(name)
      if (current === request) source.value = objectUrl = URL.createObjectURL(blob)
    } catch { if (current === request) failed.value = true }
  }, { immediate: true })
  onBeforeUnmount(release)
  return { source, failed }
}
