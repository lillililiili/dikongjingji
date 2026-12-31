import { onReady } from '@dcloudio/uni-app'
import { CIRCLE_PREVIEW_ENABLED } from '../src/features/circle/application/circle-preview'

// uni can only change a native tab while a tab page is active, not during App.onShow.
export function useCircleTab() {
  onReady(() => {
    if (CIRCLE_PREVIEW_ENABLED) uni.setTabBarItem({ index: 2, visible: true })
  })
}
