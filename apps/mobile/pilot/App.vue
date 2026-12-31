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
  --pilot-ink: #152e32;
  --pilot-muted: #52696d;
  --pilot-brand: #006f68;
  --pilot-line: #d9e5e3;
  --pilot-soft: #e0f4ee;
  --pilot-deep: #083a3b;
  background: #f1f6f5;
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
.notice { color: var(--pilot-muted); line-height: 1.6; background: #fafdfe; }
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
  background: #f5f9f8;
  border: 1px solid #cadbd8;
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
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.primary, .secondary { padding: 12px 16px; font-weight: 650; }
.primary { background: var(--pilot-brand); color: #fff; font-weight: 700; }
.secondary { background: #fff; color: #20484b; border: 1px solid #b4cfcc; }
.link { background: transparent; color: var(--pilot-brand); padding: 4px 0; font-size: 14px; }
.work [role="button"]::after, .login-page [role="button"]::after { border: none; }
button:not([disabled]):active { opacity: .82; }
button[disabled] { opacity: .62; }
.primary[disabled] { background: #dbe6e4; color: #576968; opacity: 1; }
.work .primary:not([disabled]):active { background: var(--pilot-deep); opacity: 1; }
button:focus-visible, [role="checkbox"]:focus-visible, .field:focus-within, .area:focus-within {
  outline: 2px solid var(--pilot-brand);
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
uni-tabbar .uni-tabbar { border-top: 1px solid #d8e4e1; }
uni-tabbar .uni-tabbar .uni-tabbar__label { font-size: 12px; font-weight: 600; }
uni-tabbar .uni-tabbar__item:focus-visible { outline: 2px solid #006f68; outline-offset: -3px; }
uni-page-head .uni-page-head__title { color:#fff; font-weight:700; }
uni-page-head .uni-page-head { border-bottom: 0; }
/* #endif */
.work { -webkit-tap-highlight-color: transparent; }
.work [role="button"]:focus-visible { outline: 2px solid var(--pilot-brand); outline-offset: 2px; }
@media (max-width:350px) {
  .work { padding-inline: 12px; }
}
.pilot-unread { min-width: 18px; padding: 0 5px; line-height: 18px; height: 18px; text-align: center; background: #d73623; color: white; border-radius: 10px; font-weight: 700; font-size: 11px; box-sizing: border-box; }
</style>
