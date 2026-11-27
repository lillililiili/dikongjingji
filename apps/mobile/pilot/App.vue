<script lang="ts">
import { defineComponent } from 'vue'
export default defineComponent({ name: 'PilotApp' })
</script>
<style>
page {
  background: #f1f4f7;
  color: #142033;
  font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.work {
  box-sizing: border-box;
  max-width: 620px;
  margin: 0 auto;
  padding: 16px 16px calc(24px + env(safe-area-inset-bottom));
}
.card,
.notice {
  background: #fff;
  padding: 16px;
  border: 1px solid #dee5ec;
  border-radius: 13px;
  margin-bottom: 12px;
}
.card {
  box-shadow: 0 2px 8px #162d4910;
}
.notice {
  color: #4a6076;
  line-height: 1.6;
  background: #f7f9fb;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.label,
.muted,
.small {
  color: #52637a;
  line-height: 1.55;
}
.label {
  display: block;
  font-weight: 600;
  font-size: 14px;
  margin: 12px 0 6px;
}
.small {
  font-size: 13px;
}
.title {
  display: block;
  font-size: 19px;
  font-weight: 700;
  overflow-wrap: anywhere;
  margin: 8px 0 12px;
}
.field,
.area {
  box-sizing: border-box;
  width: 100%;
  background: #edf2f6;
  border: 1px solid #e3e9ee;
  padding: 0 12px;
  border-radius: 9px;
  font-size: 16px;
  color: #142033;
}
.field {
  height: 46px;
}
.area {
  min-height: 100px;
  padding: 12px;
}
.primary,
.secondary,
.link,
.tab {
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
.primary,
.secondary {
  padding: 10px 16px;
  font-weight: 600;
}
.primary {
  background: #142033;
  color: white;
}
.secondary {
  background: #fff;
  color: #243953;
  border: 1px solid #ced8e2;
}
.link {
  background: transparent;
  color: #03699f;
  padding: 4px 0;
  font-size: 14px;
}
button::after,
.primary::after,
.secondary::after,
.link::after,
.tab::after,
.menu::after,
.task-link::after {
  border: 0;
}
button[disabled] {
  opacity: 0.55;
}
.chip {
  font-size: 13px;
  padding: 5px 8px;
  background: #edf2f6;
  color: #344960;
  border-radius: 6px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 10px 0;
}
.time {
  font-weight: 650;
  padding: 10px;
  border: 1px solid #dfe7ee;
  border-radius: 8px;
  background: #f8fafc;
}
.error {
  color: #a02332;
  line-height: 1.5;
  margin: 10px 0;
  overflow-wrap: anywhere;
}
.empty {
  padding: 32px 16px;
  text-align: center;
  color: #52637a;
}
.actionbar {
  margin: 14px 0;
}
.rule {
  border-top: 1px solid #e2e9ef;
  margin: 12px 0;
}
.srmsg {
  white-space: pre-line;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
</style>
