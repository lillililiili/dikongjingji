<script setup lang="ts">
import PromotionQr from '@/core/promotion/PromotionQr.vue'
import { computed, ref } from 'vue'

import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatYuan } from '@/core/ui/money'

import {
  merchantKindLabel,
  priceUnitLabel,
  type CatalogApi,
  type OpsOffer,
  type OpsProductDetail,
} from './catalog-api'
import OfferDialog from './OfferDialog.vue'
import { stockLabel } from './offer-form'

const props = defineProps<{
  api: CatalogApi
  detail: OpsProductDetail
  /** 商家工作台：供给只能是本机构的。 */
  merchant?: boolean
}>()

const emit = defineEmits<{
  changed: [detail: OpsProductDetail]
}>()

const target = ref<OpsOffer | 'new' | null>(null)
const busy = ref(false)
const noSku = computed(() => props.detail.skus.length === 0)

function changed(detail: OpsProductDetail): void {
  target.value = null
  emit('changed', detail)
}

function reloaded(detail: OpsProductDetail, latest: OpsOffer | null): void {
  target.value = latest
  emit('changed', detail)
}

async function toggle(offer: OpsOffer): Promise<void> {
  const activating = offer.status !== 'ACTIVE'
  const where = offer.cityName ?? '全国'
  const confirmed = await confirmAction({
    title: activating ? '确认启用供给' : '确认停用供给',
    message: activating
      ? `启用“${offer.merchantName} · ${offer.skuName} · ${where}”？商品已上架时，App 上马上能看到、能下单。`
      : `停用“${offer.merchantName} · ${offer.skuName} · ${where}”？App 上不再显示这家的这个规格，购物车里的也会失效。`,
    confirmText: activating ? '启用' : '停用',
    danger: !activating,
  })
  if (!confirmed) return
  busy.value = true
  try {
    emit('changed', await props.api.changeOfferStatus(props.detail.product.productId, offer.offerId,
      activating ? 'ACTIVATE' : 'DEACTIVATE', offer.version))
    notifyRecorded(activating ? '启用供给' : '停用供给', '操作记录')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}

async function remove(offer: OpsOffer): Promise<void> {
  if (offer.status !== 'DISABLED' || busy.value) return
  const where = offer.cityName ?? '全国'
  const confirmed = await confirmAction({
    title: '确认删除供给',
    message: `删除“${offer.merchantName} · ${offer.skuName} · ${where}”？删除后不能恢复。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return
  busy.value = true
  try {
    emit('changed', await props.api.removeOffer(props.detail.product.productId, offer.offerId, offer.version))
    notifyRecorded('删除供给', '操作记录')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="toolbar">
    <span class="hint">按商家、规格和城市分别设置供给。城市留空表示全国。新建后需手动启用，标价购买和直接租赁需先登记有效收款账户。</span>
    <el-button type="primary" :disabled="noSku" @click="target = 'new'">新建供给</el-button>
  </div>
  <el-alert v-if="noSku" type="info" :closable="false" title="先在“规格”里建一个规格，再加供给。" class="notice" />
  <el-table :data="detail.offers" row-key="offerId" border empty-text="还没有供给">
    <el-table-column label="规格" min-width="150">
      <template #default="{ row }">{{ (row as OpsOffer).skuName }}</template>
    </el-table-column>
    <el-table-column label="商家" min-width="190">
      <template #default="{ row }">
        <div>{{ (row as OpsOffer).merchantName }}</div>
        <div class="sub">{{ merchantKindLabel((row as OpsOffer).merchantKind) }}</div>
        <PromotionQr v-if="!merchant && row.status === 'ACTIVE'" link
                     :target="{ kind: 'MERCHANT', id: row.merchantId, name: row.merchantName, cityCode: row.cityCode, cityName: row.cityName }" />
        <div v-if="!(row as OpsOffer).merchantCollecting" class="warn">未登记收款账户</div>
      </template>
    </el-table-column>
    <el-table-column label="城市" width="100">
      <template #default="{ row }">{{ (row as OpsOffer).cityCode ? ((row as OpsOffer).cityName ?? (row as OpsOffer).cityCode) : '全国' }}</template>
    </el-table-column>
    <el-table-column v-if="detail.product.saleMode === 'RENT'" label="租赁方式" width="106">
      <template #default="{ row }">{{ row.rentalMode === 'DIRECT' ? '直接租赁' : '询价租赁' }}</template>
    </el-table-column>
    <el-table-column label="价格" width="130">
      <template #default="{ row }">
        <template v-if="(row as OpsOffer).priceAmountMinor !== null">
          {{ formatYuan((row as OpsOffer).priceAmountMinor) }}
          <span class="sub">/{{ priceUnitLabel((row as OpsOffer).priceUnit).replace('每', '') }}</span>
        </template>
        <span v-else class="sub">询价</span>
      </template>
    </el-table-column>
    <el-table-column v-if="detail.product.saleMode === 'RENT'" label="线下押金（每台）" width="160">
      <template #default="{ row }">
        {{ row.rentalDepositMinor == null ? '未约定' : row.rentalDepositMinor === 0 ? '免押' : formatYuan(row.rentalDepositMinor) }}
      </template>
    </el-table-column>
    <el-table-column :label="detail.product.saleMode === 'RENT' ? '可租台数' : '可售库存'" min-width="110">
      <template #default="{ row }">
        <span :class="{ warn: (row as OpsOffer).stockQuantity === 0 }" :data-testid="`offer-stock-${row.offerId}`">{{ row.rentalMode === 'DIRECT' ? `${row.stockQuantity} 台` : stockLabel((row as OpsOffer).stockQuantity) }}</span>
      </template>
    </el-table-column>
    <el-table-column :label="detail.product.saleMode === 'RENT' ? '交接' : '配送'" min-width="180">
      <template #default="{ row }">
        <div v-if="row.rentalMode === 'DIRECT' && row.expressAvailable">商家送取 · 已含费用</div>
        <div v-else-if="(row as OpsOffer).expressAvailable">
          快递 · {{ (row as OpsOffer).shippingFeeMinor === 0 ? '包邮' : `运费 ${formatYuan((row as OpsOffer).shippingFeeMinor)}` }}
        </div>
        <div v-if="(row as OpsOffer).pickupPoint" class="sub">自提：{{ (row as OpsOffer).pickupPoint }}</div>
      </template>
    </el-table-column>
    <el-table-column v-if="detail.product.saleMode !== 'RENT'" label="赠送课程" min-width="150">
      <template #default="{ row }">
        <template v-if="row.giftCourses?.length">
          <div v-for="course in row.giftCourses" :key="course.courseId">
            {{ course.title }}<el-tag v-if="!course.listed" type="warning" size="small">已下架</el-tag>
          </div>
        </template>
        <span v-else>—</span>
      </template>
    </el-table-column>
    <el-table-column label="状态" width="80">
      <template #default="{ row }">
        <el-tag :type="(row as OpsOffer).status === 'ACTIVE' ? 'success' : 'info'">
          {{ (row as OpsOffer).status === 'ACTIVE' ? '启用' : '停用' }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column label="操作" width="170" fixed="right">
      <template #default="{ row }">
        <el-button link type="primary" :disabled="busy" @click="target = row as OpsOffer">编辑</el-button>
        <el-button link :type="(row as OpsOffer).status === 'ACTIVE' ? 'danger' : 'primary'" :disabled="busy"
                   @click="toggle(row as OpsOffer)">
          {{ (row as OpsOffer).status === 'ACTIVE' ? '停用' : '启用' }}
        </el-button>
        <el-button v-if="(row as OpsOffer).status === 'DISABLED'" link type="danger" :disabled="busy"
                   :data-testid="`offer-remove-${(row as OpsOffer).offerId}`"
                   @click="remove(row as OpsOffer)">删除</el-button>
      </template>
    </el-table-column>
  </el-table>

  <OfferDialog :api="api" :detail="detail" :target="target" :merchant="merchant" @close="target = null"
               @reloaded="reloaded"
               @changed="changed" />
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

.hint,
.sub {
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.warn {
  font-size: 12px;
  color: var(--el-color-danger);
}

.notice {
  margin-bottom: 12px;
}
</style>
