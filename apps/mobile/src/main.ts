import { createPinia } from 'pinia'
import { createSSRApp } from 'vue'

import App from './App.vue'
// #ifdef H5
import { createBackGuard } from './app-shell/navigation/h5-back-guard'
// #endif

export function createApp() {
  const app = createSSRApp(App)

  app.use(createPinia())

  // #ifdef H5
  // 兼容已发出的旧专题分享链接，首次路由解析前回到发现页。
  if (typeof window !== 'undefined' && /^#\/pages\/content\/topic(?:\?|$)/.test(window.location.hash)) {
    window.history.replaceState(window.history.state, '', '#/pages/discover/index')
  }
  uni.addInterceptor('navigateBack', {
    invoke: createBackGuard(() => getCurrentPages().slice(-1)[0]),
  })
  // #endif

  return {
    app,
  }
}

