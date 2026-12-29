<script setup lang="ts">
/**
 * 运营端首页“经营概览”（契约 contracts/openapi-ops-dashboard.yaml）：全平台的客户、机构、成交、转化、来源、城市、
 * 平台资源和待处理。数字都是接口现算的，没有估算；待处理只给当前账号进得去的页面加链接。
 */
import { Box, Calendar, Collection, Cpu, MapLocation, OfficeBuilding, Refresh, Tools } from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'

import { useSessionStore } from '@/core/auth/session'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { formatDateTime } from '@/core/ui/format'

import { SOURCE_LABELS } from '../lookup/lookup-api'
import {
  changeRatio,
  createDashboardApi,
  DASHBOARD_DAYS,
  formatBigMoney,
  formatCount,
  hasScaleData,
  percent,
  type Dashboard,
  type DashboardApi,
  type DashboardDays,
} from './dashboard-api'
import OperationStart from './OperationStart.vue'
import PlatformScale from './PlatformScale.vue'
import ShareBars, { type ShareRow } from './ShareBars.vue'
import TrendChart from './TrendChart.vue'

const start=ref<InstanceType<typeof OperationStart>>()
const props = defineProps<{
  api?: DashboardApi
}>()

const api = props.api ?? createDashboardApi(http)
const router = useRouter()
const session = useSessionStore()
const days = ref<DashboardDays>(30)
const data = shallowRef<Dashboard | null>(null)
const loading = ref(false)
const error = ref('')
let controller: AbortController | null = null

async function load(): Promise<void> {
  controller?.abort()
  const current = new AbortController()
  controller = current
  loading.value = true
  error.value = ''
  if (data.value && data.value.days !== days.value) data.value = null
  try {
    const result = await api.dashboard(days.value, current.signal)
    if (controller !== current) return
    if (!hasScaleData(result)) {
      data.value = null
      error.value = '平台规模数据不完整，请刷新重试或联系管理员检查后台版本'
      return
    }
    data.value = result
  } catch (failure) {
    if (controller === current && !current.signal.aborted) error.value = errorMessage(failure)
  } finally {
    if (controller === current) loading.value = false
  }
}

onMounted(() => {
  void load()
})

onBeforeUnmount(() => controller?.abort())

interface Kpi {
  key: string
  label: string
  value: string
  change: number | null
  hint: string
}

const kpis = computed<Kpi[]>(() => {
  const d = data.value
  if (!d) return []
  return [
    {
      key: 'net',
      label: '净成交额',
      value: formatBigMoney(d.trade.netPaidMinor),
      change: changeRatio(d.trade.netPaidMinor, d.trade.previousNetPaidMinor),
      hint: `实付 ${formatBigMoney(d.trade.paidMinor)}，已退 ${formatBigMoney(d.trade.refundedMinor)}`,
    },
    {
      key: 'orders',
      label: '付款订单',
      value: formatCount(d.trade.paidOrders),
      change: changeRatio(d.trade.paidOrders, d.trade.previousPaidOrders),
      hint: '按付款时间统计',
    },
    {
      key: 'buyers',
      label: '付款客户',
      value: formatCount(d.trade.payingCustomers),
      change: changeRatio(d.trade.payingCustomers, d.trade.previousPayingCustomers),
      hint: '按客户账号去重',
    },
    {
      key: 'average',
      label: '客单价',
      value: formatBigMoney(d.trade.averageOrderMinor),
      change: null,
      hint: '净成交额 ÷ 付款订单',
    },
  ]
})

const people = computed<Kpi[]>(() => {
  const d = data.value
  if (!d) return []
  return [
    {
      key: 'new',
      label: '本期新增用户',
      value: formatCount(d.customers.newInPeriod),
      change: changeRatio(d.customers.newInPeriod, d.customers.newPreviousPeriod),
      hint: `当前有 ${formatCount(d.customers.enterprises)} 家企业开通采购`,
    },
    {
      key: 'providers',
      label: '全部经营机构',
      value: formatCount(d.organizations.providers),
      change: null,
      hint: `资质已审核 ${formatCount(d.organizations.qualificationReviewed)}，本期新增 ${formatCount(d.organizations.newInPeriod)}`,
    },
    {
      key: 'merchants',
      label: '已开通收款的机构',
      value: formatCount(d.organizations.collectingMerchants),
      change: null,
      hint: `有在售报价的机构 ${formatCount(d.organizations.sellingMerchants)} 家（不限资质）`,
    },
  ]
})

const funnelRows = computed<ShareRow[]>(() => {
  const d = data.value
  if (!d) return []
  const rate = (part: number) => {
    const value = percent(part, d.funnel.submitted)
    return value === null ? undefined : `${value}%`
  }
  return [
    { key: 'submitted', label: '提交订单', value: d.funnel.submitted, valueText: formatCount(d.funnel.submitted) },
    {
      key: 'paid',
      label: '完成付款',
      value: d.funnel.paid,
      valueText: formatCount(d.funnel.paid),
      note: rate(d.funnel.paid),
    },
    {
      key: 'kept',
      label: '没有全额退款',
      value: d.funnel.kept,
      valueText: formatCount(d.funnel.kept),
      note: rate(d.funnel.kept),
    },
  ]
})

const sourceRows = computed<ShareRow[]>(() => {
  const d = data.value
  if (!d) return []
  return d.bySource.map((share) => ({
    key: share.source,
    label: SOURCE_LABELS[share.source] ?? share.source,
    value: share.netPaidMinor,
    valueText: formatBigMoney(share.netPaidMinor),
    note: `${formatCount(share.paidOrders)} 单`,
  }))
})

const cityRows = computed<ShareRow[]>(() => {
  const d = data.value
  if (!d) return []
  return d.byCity.map((share) => ({
    key: share.cityCode,
    label: share.cityName,
    value: share.netPaidMinor,
    valueText: formatBigMoney(share.netPaidMinor),
    note: `${formatCount(share.paidOrders)} 单`,
  }))
})

const cityOptions = [
  { key: 'customersByCity', label: '用户', unit: '人' },
  { key: 'serviceProvidersByCity', label: '服务商', unit: '家' },
  { key: 'merchantsByCity', label: '商家', unit: '家' },
] as const
const cityGroup = shallowRef<typeof cityOptions[number]>(cityOptions[0])
const scaleCityRows = computed<ShareRow[]>(() => {
  const { key, unit } = cityGroup.value
  return (data.value?.[key] ?? []).map((row) => ({
    key: row.cityCode, label: row.cityName, value: row.count, valueText: `${formatCount(row.count)} ${unit}`,
  }))
})

const supply = computed(() => {
  const d = data.value
  if (!d) return []
  return [
    { key: 'products', path: '/catalog/products', label: '在售商品', value: d.supply.products, icon: Box, unit: '款' },
    { key: 'pro', path: '/pro-services', label: '航拍等服务', value: d.supply.proServices, icon: Tools, unit: '项' },
    { key: 'inspection', path: '/inspection-services', label: '巡检服务', value: d.supply.inspectionServices, icon: Cpu, unit: '项' },
    { key: 'activities', path: '/activities', label: '活动', value: d.supply.activities, icon: Calendar, unit: '项' },
    { key: 'venues', path: '/venues', label: '场馆', value: d.supply.venues, icon: OfficeBuilding, unit: '个' },
    { key: 'courses', path: '/courses', label: '课程', value: d.supply.courses, icon: Collection, unit: '门' },
  ]
})

const engagement = computed(() => {
  const d = data.value
  if (!d) return []
  return [
    { key: 'checkin', label: '到场核销人次', value: d.engagement.checkinPeople },
    { key: 'enroll', label: '活动报名', value: d.engagement.activityEnrollments },
    { key: 'venue', label: '到馆预约', value: d.engagement.venueBookings },
    { key: 'inspection', path: '/inspection-services', label: '巡检预约', value: d.engagement.inspectionReservations },
  ]
})

interface Todo {
  key: string
  label: string
  count: number
  to: string | { path: string, query: Record<string, string> }
}

function reachable(to: Todo['to']): boolean {
  const resolved = router.resolve(to)
  if (resolved.name === 'not-found') return false
  const roles = resolved.meta.roles as readonly string[] | undefined
  return session.can(roles)
}

const todos = computed(() => {
  const d = data.value
  if (!d) return []
  const items: Todo[] = [
    { key: 'qualification', label: '入驻及身份待审核', count: d.todo.qualificationReviews, to: '/organization-applications' },
    { key: 'merchant', label: '商家资料待审核', count: d.todo.merchantProfileReviews, to: '/merchant-profiles' },
    { key: 'provider', label: '服务商资料待审核', count: d.todo.providerProfileReviews, to: '/provider-profiles' },
    { key: 'feedback', label: '举报与反馈待处理', count: d.todo.pendingFeedback, to: '/feedback' },
    {
      key: 'conversation',
      label: '客服会话待回复',
      count: d.todo.conversationsAwaitingReply,
      to: { path: '/support/conversations', query: {
        scope: session.can(['PLATFORM_OPERATOR']) ? 'ALL' : 'MINE', queue: 'AWAITING_REPLY',
      } },
    },
    {
      key: 'refund',
      label: '退款异常的订单',
      count: d.todo.refundFailedOrders,
      to: { path: '/lookup/orders', query: { status: 'REFUND_FAILED' } },
    },
  ]
  return items.map((item) => ({ ...item, link: reachable(item.to) }))
})

const todoTotal = computed(() => todos.value.reduce((sum, item) => sum + item.count, 0))

function changeText(change: number | null): string {
  if (change === null) return ''
  if (change === 0) return '持平'
  return `${change > 0 ? '↑' : '↓'} ${Math.abs(change)}%`
}

function changeClass(change: number | null): string {
  if (change === null || change === 0) return 'kpi__change--flat'
  return change > 0 ? 'kpi__change--up' : 'kpi__change--down'
}
</script>

<template>
  <section class="dashboard" data-testid="ops-dashboard">
    <div class="dashboard__overview">
      <header class="dashboard__head">
        <div>
          <h1 class="dashboard__title">经营概览</h1>
          <p v-if="data && !error" class="dashboard__meta">
            <span>{{ data.fromDate }} 至 {{ data.toDate }}（北京时间）</span>
            <span>更新于 {{ formatDateTime(data.generatedAt) }}</span>
          </p>
        </div>
        <div class="dashboard__actions">
          <el-radio-group v-model="days" size="default" data-testid="dashboard-days" @change="load()">
            <el-radio-button v-for="value in DASHBOARD_DAYS" :key="value" :value="value">近 {{ value }} 天</el-radio-button>
          </el-radio-group>
          <el-button :icon="Refresh" :loading="loading" @click="load(); start?.refresh()">刷新</el-button>
        </div>
      </header>

      <OperationStart ref="start" v-if="session.can(['PLATFORM_OPERATOR'])" />
      <PlatformScale v-if="data && !error" :data="data" />
    </div>

    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon>
      <el-button size="small" @click="load()">重新加载</el-button>
    </el-alert>
    <div v-else-if="!data" v-loading="true" class="dashboard__placeholder" />

    <template v-else>
      <div class="grid grid--wide">
        <article class="panel trend-panel">
          <TrendChart :daily="data.daily">
            <h2 class="panel__title">每日趋势</h2>
          </TrendChart>
        </article>
        <article class="panel supply">
          <div class="supply__heading">
            <h2 class="panel__title">平台资源</h2>
            <span>当前已上架或发布</span>
          </div>
          <dl class="supply__list">
            <div v-for="item in supply" :key="item.key" class="supply__item">
              <dt><el-icon aria-hidden="true"><component :is="item.icon" /></el-icon>
                <router-link v-if="session.can(['PLATFORM_OPERATOR'])" :to="item.path" :aria-label="'管理'+item.label">{{ item.label }}<span class="manage-arrow" aria-hidden="true"></span></router-link>
                <template v-else>{{ item.label }}</template>
              </dt>
              <dd>{{ formatCount(item.value) }} <span>{{ item.unit }}</span></dd>
            </div>
          </dl>
        </article>
      </div>

      <div class="dashboard__top-card">
        <h2 class="panel__title results-title">经营成果</h2>
        <div class="hero" data-testid="dashboard-hero">
          <div class="hero__primary">
            <span class="hero__label">平台累计净成交</span>
            <strong class="hero__value">{{ formatBigMoney(data.trade.lifetimeNetPaidMinor) }}</strong>
            <span class="hero__note">累计实付减已退，不分期</span>
          </div>
          <div class="hero__metrics">
            <div class="hero__metric">
              <span>本期实付总额</span>
              <strong>{{ formatBigMoney(data.trade.paidMinor) }}</strong>
            </div>
            <div class="hero__metric">
              <span>本期累计退款</span>
              <strong>{{ formatBigMoney(data.trade.refundedMinor) }}</strong>
            </div>
          </div>
        </div>
      </div>

      <div v-loading="loading" class="kpis kpis--trade">
        <article v-for="item in kpis" :key="item.key" class="kpi kpi--strong" :data-testid="`kpi-${item.key}`">
          <span class="kpi__label">{{ item.label }}</span>
          <strong class="kpi__value">{{ item.value }}</strong>
          <span class="kpi__foot">
            <span v-if="item.change !== null" class="kpi__change" :class="changeClass(item.change)">
              {{ changeText(item.change) }}<small> 较上期</small>
            </span>
            <span class="kpi__hint">{{ item.hint }}</span>
          </span>
        </article>
      </div>

      <div class="kpis kpis--people">
        <article v-for="item in people" :key="item.key" class="kpi" :data-testid="`kpi-${item.key}`">
          <span class="kpi__label">{{ item.label }}</span>
          <strong class="kpi__value">{{ item.value }}</strong>
          <span class="kpi__foot">
            <span v-if="item.change !== null" class="kpi__change" :class="changeClass(item.change)">
              {{ changeText(item.change) }}<small> 较上期</small>
            </span>
            <span class="kpi__hint">{{ item.hint }}</span>
          </span>
        </article>
      </div>

      <div class="grid grid--three">
        <article class="panel">
          <h2 class="panel__title">下单转化</h2>
          <p class="panel__note">统计期内提交的订单走到哪一步</p>
          <ShareBars :rows="funnelRows" empty-text="统计期内没有订单" />
        </article>
        <article class="panel">
          <h2 class="panel__title">成交来源</h2>
          <p class="panel__note">按净成交额排序</p>
          <ShareBars :rows="sourceRows" ranked empty-text="统计期内没有付款订单" />
        </article>
        <article class="panel">
          <h2 class="panel__title">成交城市</h2>
          <p class="panel__note">净成交额前 8 的城市</p>
          <ShareBars :rows="cityRows" ranked empty-text="统计期内没有付款订单" />
        </article>
      </div>

      <div class="grid grid--three">
        <article class="panel regions" data-testid="scale-cities">
          <div class="regions__head">
            <h2 class="panel__title">城市分布</h2>
            <div class="regions__switch" role="group" aria-label="城市分布类型">
              <button v-for="option in cityOptions" :key="option.key" type="button"
                      :aria-pressed="option.key === cityGroup.key" @click="cityGroup = option">
                {{ option.label }}
              </button>
            </div>
          </div>
          <p class="panel__note">
            {{ cityGroup.key === 'customersByCity' ? '按最近一次有城市记录的登录统计' : '按机构登记城市' }} · 数量前 8 名
          </p>
          <ShareBars v-if="scaleCityRows.length" :rows="scaleCityRows" ranked empty-text="暂无城市记录" />
          <div v-else class="regions__empty">
            <el-icon aria-hidden="true"><MapLocation /></el-icon>
            <span>暂无城市记录</span>
          </div>
        </article>

        <article class="panel">
          <h2 class="panel__title">到场与预约</h2>
          <p class="panel__note">统计期内</p>
          <dl class="counts">
            <div v-for="item in engagement" :key="item.key" class="counts__cell">
              <dt>{{ item.label }}</dt>
              <dd>{{ formatCount(item.value) }}</dd>
            </div>
          </dl>
        </article>

        <article class="panel" data-testid="dashboard-todo">
          <h2 class="panel__title">
            待处理
            <span v-if="todoTotal > 0" class="panel__badge">{{ todoTotal }}</span>
          </h2>
          <p class="panel__note">当前还没处理的事项</p>
          <ul class="todos">
            <li v-for="item in todos" :key="item.key" :class="{ 'todos__item--done': item.count === 0 }">
              <router-link v-if="item.link && item.count > 0" :to="item.to">{{ item.label }}</router-link>
              <span v-else>{{ item.label }}</span>
              <strong>{{ formatCount(item.count) }}</strong>
            </li>
          </ul>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
.dashboard {
  --board-ink: var(--admin-heading);
  --board-muted: var(--admin-text-muted);
  --board-blue: var(--el-color-primary);
  --board-radius: 9px;
  --board-shadow: 0 0 0 1px var(--admin-border);
  --board-numerals: 'Segoe UI', 'Microsoft YaHei UI', Arial, sans-serif;
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--board-ink);
}

.dashboard__head,
.dashboard__actions,
.dashboard__meta,
.supply__heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}

.dashboard__head {
  justify-content: space-between;
  gap: 12px;
  margin: 0 0 16px;
}

.dashboard__title {
  margin: 0;
  font-size: 22px;
  font-weight: 650;
  color: var(--board-ink);
}

.dashboard__meta {
  gap: 4px 12px;
  margin: 5px 0 0;
  font-size: 12px;
  color: var(--board-muted);
  font-variant-numeric: tabular-nums;
}

.dashboard__actions { gap: 10px; }
.dashboard__actions :deep(.el-radio-group) { flex-wrap: nowrap; }
.dashboard__actions :deep(.el-radio-button__inner) { padding: 9px 16px; }
.dashboard__actions :deep(.el-button) { height: 34px; border-radius: 7px; }
.dashboard__actions :deep(.el-radio-button:first-child .el-radio-button__inner) { border-radius: 7px 0 0 7px; }
.dashboard__actions :deep(.el-radio-button:last-child .el-radio-button__inner) { border-radius: 0 7px 7px 0; }

.dashboard__placeholder,
.dashboard__top-card,
.panel,
.kpi {
  min-width: 0;
  background: #fff;
  border-radius: var(--board-radius);
  box-shadow: var(--board-shadow);
}

.dashboard__placeholder { min-height: 300px; }
.trend-panel { container-type: inline-size; }
.supply {
  display: flex;
  flex-direction: column;
  container-type: inline-size;
}

.supply__heading { justify-content: space-between; gap: 6px; }
.supply__heading span { font-size: 12px; color: var(--board-muted); }
.supply__list {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 16px 0 0;
  gap: 0 20px;
}

.supply__item {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 10px 4px;
}
.supply__item:nth-child(n+3) { border-top: 1px solid #edf1f6; }
.supply__item{position:relative}
.supply__item a{color:inherit;text-decoration:none}
.supply__item a span{margin-left:3px;color:#6784a3}
.supply__item a::after{position:absolute;inset:0;content:""}
.supply__item a:hover,.supply__item a:focus-visible {color:var(--el-color-primary);text-decoration:underline}
.supply__item dt { display: flex; align-items: center; gap: 7px; font-size: 13px; color: #4a607d; }
.supply__item .el-icon { color: var(--board-blue); font-size: 17px; }
.supply__item:nth-child(2n) .el-icon { color: var(--admin-data-teal); }
.supply__item dd {
  margin: 0 0 0 24px;
  font: 650 24px/1.1 var(--board-numerals);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.supply__item dd span { font: 400 12px 'Microsoft YaHei', sans-serif; color: var(--board-muted); }
@container (max-width: 255px) {
  .supply__list { gap: 0 8px; }
  .supply__item { padding-inline: 0; }
  .supply__item dt { gap: 4px; }
  .supply__item dd { font-size: 20px; margin-left: 0; }
}
.regions__empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 26px 0;
  color: var(--board-muted);
  font-size: 13px;
}
.regions__empty .el-icon { color: #9cb8de; font-size: 40px; }

.regions__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.regions__switch {
  display: inline-flex;
}

.regions__switch button {
  padding: 4px 9px;
  border: 1px solid var(--admin-border);
  background: #fff;
  font: inherit;
  font-size: 12px;
  color: var(--admin-text);
  cursor: pointer;
}

.regions__switch button:first-child { border-radius: 4px 0 0 4px; }
.regions__switch button:last-child { border-radius: 0 4px 4px 0; }
.regions__switch button + button { margin-left: -1px; }

.regions__switch button[aria-pressed="true"] {
  position: relative;
  color: #fff;
  border-color: var(--el-color-primary);
  background: var(--el-color-primary);
}

.regions :deep(.bars__row.is-ranked) {
  grid-template-columns: 20px minmax(42px, 72px) minmax(8px, 1fr) auto;
  gap: 8px;
}

.panel__title.results-title {
  padding: 18px 22px 0;
}

.hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 22px 20px;
}

.hero__primary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 12px;
}

.hero__label {
  font-size: 14px;
  font-weight: 500;
  color: var(--admin-text-secondary);
}

.hero__value {
  font: 700 32px var(--board-numerals);
  font-variant-numeric: tabular-nums;
  color: var(--board-blue);
}

.hero__note {
  font-size: 12px;
  color: var(--board-muted);
}

.hero__metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 28px;
}

.hero__metric {
  padding-left: 20px;
  border-left: 1px solid var(--admin-border);
}

.hero__metric span {
  display: block;
  font-size: 12px;
  color: var(--board-muted);
}

.hero__metric strong {
  display: block;
  margin-top: 3px;
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--board-ink);
}

.kpis {
  display: grid;
  gap: 16px;
}

.kpis--trade, .kpis--people {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
}

.kpi {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 18px 20px;
}

.kpi__label {
  font-size: 13px;
  color: var(--admin-text-secondary);
}

.kpi__value {
  font-size: 24px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--board-ink);
}

.kpi--strong .kpi__value {
  font-size: 26px;
}

.kpi__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  padding-top: 8px;
  border-top: 1px solid #f5f5f5;
  font-size: 12px;
}

.kpi__change {
  font-weight: 600;
}

.kpi__change small {
  font-weight: 400;
  color: var(--board-muted);
}

.kpi__change--up {
  color: #009a29;
}

.kpi__change--down {
  color: #d9363e;
}

.kpi__change--flat {
  color: var(--board-muted);
}

.kpi__hint {
  color: var(--board-muted);
}

.grid {
  display: grid;
  gap: 16px;
}

.grid--wide {
  grid-template-columns: minmax(0, 1.75fr) minmax(320px, 1fr);
}

.grid--three {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 275px), 1fr));
}

@media (max-width: 1100px) {
  .grid--wide {
    grid-template-columns: minmax(0, 1fr);
  }
}

.panel {
  padding: 20px 22px;
}

.panel__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--board-ink);
}

.panel__badge {
  min-width: 20px;
  padding: 0 6px;
  border-radius: 10px;
  background: #fff1f0;
  border: 1px solid #ffa39e;
  color: #cf1322;
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}

.panel__note {
  margin: 8px 0 16px;
  font-size: 12px;
  color: var(--board-muted);
}

.counts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;
  margin: 0;
}

.counts__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 4px;
  background: #f5f8fc;
}

.counts dt {
  font-size: 12px;
  color: var(--board-muted);
}

.counts dd {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--board-ink);
}

.todos {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 13.5px;
}

.todos li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px solid #f5f5f5;
}

.todos li:last-child {
  border-bottom: 0;
}

.todos a {
  color: var(--el-color-primary);
  text-decoration: none;
}

.todos a:hover {
  text-decoration: underline;
}

.todos strong {
  font-variant-numeric: tabular-nums;
}

.todos__item--done {
  color: var(--board-muted);
}

@media (max-width: 640px) {
  .dashboard { gap: 12px; --board-radius: 9px; }
  .dashboard__title { font-size: 19px; }
  .dashboard__head { margin: 4px 0 12px; }
  .dashboard__meta { line-height: 1.5; }
  .dashboard__actions { gap: 6px; }
  .dashboard__actions :deep(.el-radio-button__inner) { padding: 8px 6px; font-size: 12px; }
  .dashboard__actions :deep(.el-button) { padding: 8px; height: 30px; font-size: 12px; }
  .panel, .kpi, .hero { padding: 16px 12px; }
  .panel__title.results-title { padding: 16px 12px 0; }
  .kpis, .grid { gap: 12px; }
  .hero__metric { padding-left: 8px; }
  .hero__metrics { gap: 12px; }
}
.manage-arrow::after { content: ' ›'; }
</style>
