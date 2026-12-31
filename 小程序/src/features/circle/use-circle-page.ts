import { onLoad, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'
import { preview, syncPreviewAccount } from './preview'

export function useCirclePage() {
  const id = ref('')
  onLoad(query => {
    if (!preview) {
      uni.switchTab({ url: '/pages/discover/index' })
      return
    }
    id.value = query?.id || ''
  })
  onShow(syncPreviewAccount)
  return id
}
