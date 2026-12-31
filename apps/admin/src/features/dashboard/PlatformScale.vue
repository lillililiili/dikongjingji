<script setup lang="ts">
import { DataAnalysis, DocumentChecked, InfoFilled, Location, OfficeBuilding, Shop, User } from '@element-plus/icons-vue'
import { computed } from 'vue'

import { formatCount, type Dashboard } from './dashboard-api'

const props = defineProps<{ data: Dashboard }>()

const primary = computed(() => {
  const { customers, organizations } = props.data
  return [
    { key: 'customers', label: '注册用户', value: customers.total, unit: '人', icon: User,
      added: customers.newInPeriod },
    { key: 'service-providers', label: '入驻服务商', value: organizations.serviceProviders, unit: '家', icon: OfficeBuilding,
      added: organizations.newServiceProviders },
    { key: 'mall-merchants', label: '入驻商家', value: organizations.merchants, unit: '家', icon: Shop,
      added: organizations.newMerchants },
  ]
})

const secondary = computed(() => {
  const { customers, trade, supply } = props.data
  return [
    { key: 'active', label: '本期活跃用户', value: customers.activeInPeriod, unit: '人', icon: DataAnalysis,
      note: `近 ${props.data.days} 天使用过 App` },
    { key: 'cities', label: '开通城市', value: supply.openCities, unit: '座', icon: Location, note: '已开放平台服务' },
    { key: 'lifetime-orders', label: '累计付款订单', value: trade.lifetimePaidOrders, unit: '单', icon: DocumentChecked,
      note: `本期付款 ${formatCount(trade.paidOrders)} 单` },
  ]
})
</script>

<template>
  <section class="scale" data-testid="platform-scale" aria-label="平台规模">
    <div class="scale__banner">
      <div class="scale__head">
        <h2>平台规模</h2>
        <span>机构须通过资质审核，兼营各计一次</span>
        <el-popover trigger="click" placement="bottom-end" width="min(360px, 88vw)">
          <template #reference>
            <button class="scale__info" type="button">
              <el-icon aria-hidden="true"><InfoFilled /></el-icon>统计说明
            </button>
          </template>
          <div class="scale__help">
            <b>用户</b>
            <p>统计有客户身份且未注销的账号，新增按注册时间计算。</p>
            <b>入驻服务商与商家</b>
            <p>只统计资质通过、正常经营且未被暂停上架的机构。每类按机构去重。</p>
            <p>服务商需有已审核通过的服务商资料或已上架的巡检、专业服务，已停用的服务商不计入。商家需有已审核通过的商家资料或在售商品报价。</p>
            <p>本期新增按当前有效记录中最早的日期计算，取资料首次通过或服务、报价创建时间。没有日期的只计入总数。下架或停用后，历史统计可能变化。</p>
            <b>累计付款订单</b>
            <p>统计所有已付款订单，后续退款不扣减订单数。</p>
          </div>
        </el-popover>
      </div>
      <div class="scale__primary">
        <article v-for="card in primary" :key="card.key" :data-testid="`kpi-${card.key}`" class="scale__metric">
          <div class="scale__label">
            <el-icon aria-hidden="true"><component :is="card.icon" /></el-icon>{{ card.label }}
          </div>
          <div class="scale__total">
            <strong :class="{ 'is-long': card.value >= 1000000 }">{{ formatCount(card.value) }}</strong>{{ card.unit }}
          </div>
          <div class="scale__growth">本期新增 <b>{{ formatCount(card.added) }}</b> {{ card.unit }}</div>
        </article>
      </div>
    </div>
    <div class="scale__secondary">
      <article v-for="card in secondary" :key="card.key" :data-testid="`kpi-${card.key}`" class="scale__item">
        <el-icon aria-hidden="true" :class="['scale__icon', `scale__icon--${card.key}`]">
          <component :is="card.icon" />
        </el-icon>
        <div>
          <div class="scale__caption">{{ card.label }}</div>
          <div class="scale__value"><strong>{{ formatCount(card.value) }}</strong> {{ card.unit }}</div>
        </div>
        <span class="scale__note">{{ card.note }}</span>
      </article>
    </div>
  </section>
</template>

<style scoped>
.scale {
  overflow: hidden;
  container-type: inline-size;
  background: #fff;
  border-radius: var(--board-radius);
  box-shadow: var(--board-shadow);
  font-variant-numeric: tabular-nums;
}

.scale__banner {
  --inset: clamp(22px, 3.2cqw, 54px);
  padding: 21px var(--inset) 23px;
  position:relative;
  isolation:isolate;
  background: linear-gradient(105deg, #0c2e63, #12468e 66%, #105592);
  color: #fff;
}
.scale__banner::before {
  content: "";
  position: absolute;
  inset: 0 0 0 61%;
  z-index: -1;
  pointer-events: none;
  background: url('@/assets/images/flight-grid.svg') right center / auto 100% no-repeat;
  mask-image: linear-gradient(to right, transparent, #000 32%);
}
.scale__head,
.scale__label,
.scale__info,
.scale__item {
  display: flex;
  align-items: center;
}

.scale__head {
  gap: 14px;
  flex-wrap: wrap;
}

.scale__head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.scale__head span {
  color: #cbdef9;
  border-left: 1px solid #ffffff4a;
  padding-left: 14px;
  font-size: 12px;
}

.scale__info {
  cursor: pointer;
  gap: 4px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: #e4efff;
  font-size: 12px;
}
.scale__info:hover { color: #fff; text-decoration: underline; }
.scale__info:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }

.scale__help { font-size: 13px; line-height: 1.65; }
.scale__help p { margin: 3px 0 10px; }

.scale__primary,
.scale__secondary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.scale__primary {
  width: 69%;
  margin-top: 19px;
}

.scale__metric {
  position: relative;
  min-width: 0;
}

.scale__metric + .scale__metric {
  padding-left: clamp(18px, 3.2cqw, 56px);
}

.scale__metric + .scale__metric::before {
  position: absolute;
  content: "";
  left: 0;
  top: 6px;
  bottom: 6px;
  width: 1px;
  background: linear-gradient(transparent, #ffffff65 35%, #ffffff65 65%, transparent);
}

.scale__label {
  gap: 8px;
  color: #f6f7fa;
  font-size: 15px;
  font-weight: 500;
}

.scale__label .el-icon { font-size: 18px; color: #89e1fb; }

.scale__total {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 9px;
  margin: 7px 0 8px;
  color: #d8dce3;
  font-size: 14px;
}

.scale__total strong {
  font: 650 clamp(34px, 3.75cqw, 48px)/1.13 var(--board-numerals);
  letter-spacing: -0.025em;
  color: #fff;
  overflow-wrap: anywhere;
}

.scale__total strong.is-long { font-size: clamp(26px, 3cqw, 42px); }
.scale__growth { color: #d3e4fa; font-size: 13px; }
.scale__growth b { font: 600 15px var(--board-numerals); color: #81f4e1; }

.scale__secondary { padding: 17px 0; }
.scale__item {
  gap: 14px;
  padding: 0 clamp(14px, 2.6cqw, 42px);
  min-width: 0;
}

.scale__item + .scale__item { border-left: 1px solid #e6ecf5; }
.scale__item > div { min-width: 0; }

.scale__icon {
  flex: none;
  width: 44px;
  height: 44px;
  font-size: 23px;
  color: var(--el-color-primary);
  background: var(--admin-brand-surface);
  border-radius: 9px;
}
.scale__icon--cities { color: var(--admin-data-teal); background: #e4f7f4; }
.scale__icon--lifetime-orders { color: #4a53bb; background: #f0efff; }
.scale__caption { color: #485b76; font-size: 13px; }
.scale__note { font-size: 12px; color: var(--board-muted); margin-left: auto; }
.scale__value { color: #5b6d83; font-size: 13px; margin-top: 3px; }
.scale__value strong { color: var(--board-ink); font: 650 26px/1.15 var(--board-numerals); overflow-wrap: anywhere; }

@container (max-width: 1000px) {
  .scale__note { display: none; }
  .scale__primary { width: 73%; }
  .scale__banner::before { background-size: 120% auto; }
  .scale__total strong { font-size: clamp(26px, 4.2cqw, 40px); }
  .scale__total strong.is-long { font-size: clamp(21px, 2.9cqw, 29px); }
}

@container (max-width: 730px) {
  .scale__banner::before { opacity:.15; }
  .scale__primary { width: 100%; }
  .scale__banner {
    padding: 20px;
    background: #123f80;
  }
  .scale__item { gap: 7px; padding: 0 12px; }
  .scale__icon { width: 32px; height: 32px; font-size: 18px; border-radius: 9px; }
}

@container (max-width: 530px) {
  .scale__banner { padding: 16px; }
  .scale__head { justify-content: space-between; gap: 6px; }
  .scale__head h2 { font-size: 15px; }
  .scale__head span { order: 1; width: 100%; font-size: 11px; border: 0; padding: 0; }
  .scale__primary { margin-top: 12px; grid-template-columns: 1fr; }
  .scale__metric, .scale__metric + .scale__metric {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 2px 8px;
    padding: 10px 0;
  }
  .scale__metric:last-child { padding-bottom: 0; }
  .scale__metric + .scale__metric { border-top: 1px solid #ffffff2e; }
  .scale__metric + .scale__metric::before { display: none; }
  .scale__label { font-size: 13px; gap: 5px; }
  .scale__label .el-icon { font-size: 15px; }
  .scale__total { justify-content: flex-end; font-size: 12px; margin: 0; gap: 4px; }
  .scale__total strong, .scale__total strong.is-long { font-size: clamp(21px, 8cqw, 30px); }
  .scale__growth { grid-column: 1 / -1; text-align: right; font-size: 12px; }
  .scale__growth b { font-size: 12px; }
  .scale__secondary { padding: 12px 0; }
  .scale__item { display: block; padding: 0 4px; text-align: center; }
  .scale__caption { font-size: 11px; }
  .scale__icon { display: none; }
  .scale__value strong { font-size: 19px; }
  .scale__value { font-size: 11px; }
}
</style>
