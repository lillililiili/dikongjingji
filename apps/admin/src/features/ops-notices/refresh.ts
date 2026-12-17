import { ref } from 'vue'

// 只通知顶栏重新向服务端取数，页面不自行扣减，以免与其他运营的处理重复。
export const pendingNoticeRevision = ref(0)

export function refreshPendingNotices(): void {
  pendingNoticeRevision.value++
}
