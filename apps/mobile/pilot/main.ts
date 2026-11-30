import { createSSRApp } from 'vue'
import App from './App.vue'

export function createApp() {
  // #ifdef H5
  // uni renders buttons as custom elements on the web, including on a desktop keyboard.
  document.addEventListener('keydown', activatePilotButton)
  // #endif
  return { app: createSSRApp(App) }
}

// #ifdef H5
function activatePilotButton(event: KeyboardEvent) {
  if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return
  const element = event.target
  if (!(element instanceof HTMLElement) || !element.matches('uni-button, uni-label[role="checkbox"]')) return
  if (element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true') return
  event.preventDefault()
  element.click()
}
// #endif
