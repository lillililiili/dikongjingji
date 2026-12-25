<script lang="ts">
import { onHide, onLaunch, onShow } from '@dcloudio/uni-app'
import { defineComponent } from 'vue'

import {
  initMobilePresenceTracker,
  notifyMobilePresenceHide,
  notifyMobilePresenceShow,
} from '../src/app-shell/presence/mobile-presence-client'

export default defineComponent({
  name: 'PilotApp',
  setup() {
    onLaunch(() => {
      initMobilePresenceTracker('pilot')
    })
    onShow(() => {
      initMobilePresenceTracker('pilot')
      notifyMobilePresenceShow()
    })
    onHide(() => {
      notifyMobilePresenceHide()
    })
    return {}
  },
})
</script>
<style>
page {
  --pilot-ink: #142f35;
  --pilot-muted: #52696d;
  --pilot-brand: #00776b;
  --pilot-line: #dce7e5;
  --pilot-soft: #e8f6f1;
  --pilot-deep: #083f46;
  background: #f1f5f3;
  color: var(--pilot-ink);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
}
.work {
  box-sizing: border-box;
  max-width: 620px;
  margin: 0 auto;
  padding: 16px 16px calc(24px + env(safe-area-inset-bottom));
}
.card, .notice {
  box-sizing: border-box;
  background: white;
  padding: 17px;
  border: 1px solid var(--pilot-line);
  border-radius: 14px;
  margin-bottom: 14px;
}
.notice { color: var(--pilot-muted); line-height: 1.6; background: #f8fbfa; }
.row, .between, .stack { display: flex; gap: 10px; }
.row, .between { align-items: center; }
.between { justify-content: space-between; flex-wrap: wrap; }
.stack { flex-direction: column; }
.label, .muted, .small { color: var(--pilot-muted); line-height: 1.55; }
.label { display: block; font-weight: 650; font-size: 14px; margin: 12px 0 6px; }
.small { font-size: 13px; }
.title {
  display: block;
  font-size: 20px;
  font-weight: 700;
  overflow-wrap: anywhere;
  margin: 8px 0 12px;
}
.field, .area {
  box-sizing: border-box;
  width: 100%;
  background: #f5f8f7;
  border: 1px solid #d6e1dd;
  padding: 0 13px;
  border-radius: 10px;
  font-size: 16px;
  color: var(--pilot-ink);
}
.field { height: 48px; }
.area { min-height: 104px; padding: 12px; }
.primary, .secondary, .link, .tab {
  font: inherit;
  line-height: 1.35;
  margin: 0;
  box-sizing: border-box;
  min-height: 44px;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.primary, .secondary { padding: 12px 16px; font-weight: 650; }
.primary { background: var(--pilot-brand); color: #fff; }
.secondary { background: #fff; color: #254d47; border: 1px solid #bdcfca; }
.link { background: transparent; color: var(--pilot-brand); padding: 4px 0; font-size: 14px; }
.work [role="button"]::after, .login-page [role="button"]::after { border: none; }
button:not([disabled]):active { opacity: .82; }
button[disabled] { opacity: .62; }
button:focus-visible, [role="checkbox"]:focus-visible, .field:focus-within, .area:focus-within {
  outline: 2px solid #00776b;
  outline-offset: 2px;
}
.chip { font-size: 13px; padding: 5px 9px; background: var(--pilot-soft); color: #24584d; border-radius: 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
.time { font-weight: 650; font-variant-numeric: tabular-nums; }
.error { display: block; color: #a33035; font-size: 14px; line-height: 1.55; margin: 8px 0 12px; overflow-wrap: anywhere; }
.empty { padding: 32px 16px; text-align: center; color: var(--pilot-muted); }
.actionbar { margin: 14px 0; }
.rule { border-top: 1px solid var(--pilot-line); margin: 12px 0; }
.srmsg { white-space: pre-line; overflow-wrap: anywhere; line-height: 1.65; }
/* #ifdef H5 */
uni-page-head, uni-tabbar {
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
/* #endif */
</style>
