<script setup lang="ts">
import type { FormInstance } from 'element-plus'
import { computed, reactive, ref, shallowRef, watch } from 'vue'

import { http } from '@/core/http'
import { newIdempotencyKey } from '@/core/http/api-client'
import { ApiRequestError } from '@/core/http/api-error'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatYuan, yuanToMinor } from '@/core/ui/money'
import CityPicker from '@/features/content/components/CityPicker.vue'
import {
  createMerchantAccountApi,
  type OpsMerchantAccount,
} from '@/features/ops-merchant-account/merchant-account-api'

import {
  CATALOG_LIMITS as L,
  MERCHANT_KIND_OPTIONS,
  PRICE_UNIT_OPTIONS,
  priceAllowed,
  priceUnitsFor,
  type CatalogApi,
  type OpsOffer,
  type OpsProductDetail,
} from './catalog-api'
import OfferGiftCourses from './OfferGiftCourses.vue'
import { offerRules, priceProblem } from './catalog-rules'
import { emptyOfferForm, offerFormFrom, toOfferDraft, type OfferForm } from './offer-form'

const props = defineProps<{
  api: CatalogApi
  detail: OpsProductDetail
  /** 打开弹窗：'new' 新建；一条供给表示编辑它；null 关着。 */
  target: OpsOffer | 'new' | null
  /** 商家工作台：供给的商家就是本机构（不选商家，城市从公开城市目录里选，运营端的接口商家调不了）。 */
  merchant?: boolean
}>()

const emit = defineEmits<{
  close: []
  changed: [detail: OpsProductDetail]
  reloaded: [detail: OpsProductDetail, offer: OpsOffer | null]
}>()

const merchantApi = createMerchantAccountApi(http)

const formRef = ref<FormInstance>()
const form = reactive<OfferForm>(emptyOfferForm('BUY'))
const merchants = shallowRef<OpsMerchantAccount[]>([])
const merchantsLoading = ref(false)
const submitting = ref(false)
const stale = ref(false)
const giftsOn = ref(false)
const giftIds = ref<string[]>([])
function resetGifts(): void {
  giftsOn.value = false
  giftIds.value = []
}
let idempotencyKey = newIdempotencyKey()

const saleMode = computed(() => props.detail.product.saleMode)
const missingGifts = computed(() => saleMode.value !== 'RENT' && giftsOn.value && !giftIds.value.length)
const direct = computed(() => saleMode.value === 'RENT' && form.rentalMode === 'DIRECT')
function changeRentalMode(): void {
  if (direct.value) {
    form.priceUnit = 'DAY'
    form.shippingFeeYuan = 0
  }
  formRef.value?.clearValidate(['priceYuan', 'stockQuantity', 'priceUnit'])
}
const creating = computed(() => props.target === 'new')
const editing = computed(() => (props.target && props.target !== 'new' ? props.target : null))
const ownerMerchantId = computed(() => props.detail.product.ownerOrganizationId)
const ownerLocked = computed(() => !props.merchant && ownerMerchantId.value !== null)
const units = computed(() => PRICE_UNIT_OPTIONS.filter((option) => priceUnitsFor(saleMode.value).includes(option.value)))
const rules = computed(() => offerRules(form, () => saleMode.value, creating.value, props.merchant === true || ownerLocked.value))
const chosenMerchant = computed(() => merchants.value.find((merchant) => merchant.organizationId === form.merchantId))

watch(() => props.target, (target) => {
  stale.value = false
  if (!target) return
  idempotencyKey = newIdempotencyKey()
  const activeSku = props.detail.skus.find((sku) => sku.status === 'ACTIVE')
  Object.assign(form, target === 'new' ? emptyOfferForm(saleMode.value, activeSku?.skuId ?? '') : offerFormFrom(target))
  if (target === 'new' && ownerLocked.value && ownerMerchantId.value) {
    form.merchantId = ownerMerchantId.value
  }
  giftIds.value = (editing.value?.giftCourses ?? []).map((c) => c.courseId)
  giftsOn.value = giftIds.value.length > 0
  formRef.value?.clearValidate()
  if (target === 'new' && !props.merchant && !ownerLocked.value) void searchMerchants('')
}, { immediate: true })

watch(() => form.priceYuan, () => {
  if (!priceProblem(saleMode.value, form.priceYuan)) {
    formRef.value?.clearValidate('priceYuan')
  }
})

async function searchMerchants(keyword: string): Promise<void> {
  merchantsLoading.value = true
  try {
    merchants.value = (await merchantApi.list({ keyword, registered: '' }, 1, 20)).items
      .filter((merchant) => merchant.organizationStatus === 'ACTIVE')
  } catch (failure) {
    showError(failure)
  } finally {
    merchantsLoading.value = false
  }
}

async function submit(): Promise<void> {
  if (!formRef.value || submitting.value || stale.value || missingGifts.value) return
  if (!(await formRef.value.validate().catch(() => false))) return
  const draft = toOfferDraft(form, saleMode.value)
  if (saleMode.value !== 'RENT') draft.giftCourseIds = giftsOn.value ? [...giftIds.value] : []
  const productId = props.detail.product.productId
  const current = editing.value
  const priceChanged = current !== null && current.priceAmountMinor !== draft.priceAmountMinor
  const confirmed = await confirmAction({
    title: creating.value ? '确认新建供给' : '确认修改供给',
    message: creating.value
      ? '新建的供给是停用的，核对后再在列表里启用。'
      : (priceChanged
        ? `价格从 ${formatYuan(current.priceAmountMinor)} 改成 ${formatYuan(draft.priceAmountMinor)}，改价会单独留痕。`
        : '保存这条供给的改动？')
        + (current?.status === 'ACTIVE' ? '这条供给正在启用，保存后 App 马上按新数据显示。' : ''),
    confirmText: '保存',
    danger: priceChanged && current?.status === 'ACTIVE',
  })
  if (!confirmed) return
  submitting.value = true
  try {
    const detail = current
      ? await props.api.updateOffer(productId, current.offerId, draft, current.version)
      : await props.api.createOffer(productId, form.skuId, form.merchantId, draft, idempotencyKey)
    notifyRecorded(creating.value ? '新建供给' : (priceChanged ? '改价' : '修改供给'), '操作记录')
    emit('changed', detail)
  } catch (failure) {
    if (current && failure instanceof ApiRequestError && (failure.status === 412 || failure.code === 'OPS_VERSION_CONFLICT')) {
      stale.value = true
    } else {
      showError(failure)
    }
  } finally {
    submitting.value = false
  }
}

async function reloadOffer(): Promise<void> {
  const current = editing.value
  if (!current || submitting.value) return
  submitting.value = true
  try {
    const detail = await props.api.detail(props.detail.product.productId)
    if (editing.value?.offerId === current.offerId) {
      emit('reloaded', detail, detail.offers.find(offer => offer.offerId === current.offerId) ?? null)
    }
  } catch (failure) {
    showError(failure)
  } finally {
    submitting.value = false
  }
}

const pricePreview = computed(() => {
  const minor = yuanToMinor(form.priceYuan)
  return minor === null ? '' : `= ${minor} 分`
})
</script>

<template>
  <el-dialog :model-value="target !== null" :title="creating ? '新建在售供给' : '修改在售供给'" width="640px"
             :close-on-click-modal="false" @close="emit('close')">
    <el-alert v-if="stale" type="warning" title="供给已更新，请读取最新数据后重新编辑。" :closable="false" show-icon>
      <p>订单或其他操作可能已改变可售库存。重新加载会替换表单中尚未保存的内容。</p>
      <el-button size="small" :loading="submitting" data-testid="offer-reload" @click="reloadOffer">读取最新数据</el-button>
    </el-alert>
    <el-form v-if="target" ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="规格" prop="skuId">
        <el-select v-if="creating" v-model="form.skuId" style="width: 100%" placeholder="选择规格">
          <el-option v-for="sku in detail.skus" :key="sku.skuId" :value="sku.skuId"
                     :label="sku.status === 'ACTIVE' ? sku.name : `${sku.name}（已停用）`" />
        </el-select>
        <span v-else>{{ editing?.skuName }}</span>
      </el-form-item>
      <el-form-item v-if="!merchant" label="商家" prop="merchantId">
        <template v-if="creating && !ownerLocked">
          <el-select v-model="form.merchantId" @change="resetGifts" filterable remote :remote-method="searchMerchants"
                     :loading="merchantsLoading" placeholder="输入机构名称或编码搜索" style="width: 100%">
            <el-option v-for="merchant in merchants" :key="merchant.organizationId" :value="merchant.organizationId"
                       :label="merchant.organizationName">
              <span>{{ merchant.organizationName }}</span>
              <span :class="['merchant__pay', { 'merchant__pay--off': !(merchant.registered && merchant.active) }]">
                {{ merchant.registered && merchant.active ? '在收款' : '未登记收款账户' }}
              </span>
            </el-option>
          </el-select>
          <div v-if="chosenMerchant && !(chosenMerchant.registered && chosenMerchant.active)" class="field-warn">
            标价购买和直接租赁需先在“收款账户”登记有效账户。
          </div>
        </template>
        <div v-else-if="creating" data-testid="offer-owner-locked">
          <span>{{ detail.product.ownerName ?? detail.product.ownerOrganizationId }}</span>
          <span class="field-hint">（商家自建商品仅可配置本商家供给，不允许其他商家合售）</span>
        </div>
        <span v-else>{{ editing?.merchantName }}</span>
      </el-form-item>
      <el-form-item label="商家类型" prop="merchantKind">
        <el-radio-group v-model="form.merchantKind">
          <el-radio v-for="option in MERCHANT_KIND_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="城市">
        <CityPicker
          v-model="form.cityCode"
          :known-name="editing?.cityName"
          placeholder="不选表示全国可售"
          width="100%"
        />
      </el-form-item>
      <el-form-item v-if="saleMode === 'RENT'" label="租赁方式" required>
        <el-radio-group v-model="form.rentalMode" data-testid="offer-rental-mode" @change="changeRentalMode">
          <el-radio-button value="DIRECT">直接租赁</el-radio-button>
          <el-radio-button value="INQUIRY">询价租赁</el-radio-button>
        </el-radio-group>
        <div class="field-hint">{{ direct ? '按天自动计价，租金含交接费用。客户确认合同即可付款。' : '客户提交租期和数量后，由你确认档期、费用并报价。' }}</div>
      </el-form-item>
      <el-form-item :label="direct ? '日租金（元）' : '价格（元）'" prop="priceYuan" :required="direct || undefined">
        <el-input-number v-model="form.priceYuan" :min="0" :precision="2" :step="1" :controls="false"
                         :disabled="!priceAllowed(saleMode)" :placeholder="priceAllowed(saleMode) ? '启用前必填' : '询价不标价'"
                         style="width: 180px" />
        <el-select v-model="form.priceUnit" :disabled="direct" style="width: 110px; margin-left: 8px">
          <el-option v-for="option in units" :key="option.value" :value="option.value" :label="option.label" />
        </el-select>
        <span class="field-hint">{{ pricePreview }}</span>
      </el-form-item>
      <el-form-item v-if="saleMode === 'RENT'" label="线下押金" prop="rentalDepositYuan">
        <el-input v-model="form.rentalDepositYuan" inputmode="decimal" placeholder="未约定" style="width: 180px">
          <template #append>元/台</template>
        </el-input>
        <span class="field-hint">填 0 表示免押，留空表示未约定。押金不计入线上应付金额。</span>
      </el-form-item>
      <el-form-item :label="direct ? '可租总台数' : '可售库存'" prop="stockQuantity" :required="direct || undefined">
        <el-input-number v-model="form.stockQuantity" :precision="0" :min="0" :max="L.stock" :controls="false"
                         :placeholder="direct ? '请输入台数' : '空着表示不限'" style="width: 180px" />
        <span v-if="direct" class="field-hint">填本规格可出租的全部台数，系统按日期扣除已预订的台数。填 0 暂停新预订。</span>
        <span v-else class="field-hint">{{ saleMode === 'BUY' ? '填写此供给当前仍可下单的件数。待付款订单已占用的数量不计入，订单未付款关闭时会释放。' : '填写此供给当前可售的件数。' }}留空表示不限，0 表示缺货。</span>
      </el-form-item>
      <el-form-item v-if="saleMode !== 'RENT'" label="赠送课程">
        <el-switch v-model="giftsOn" :disabled="!merchant && !form.merchantId"
                   aria-label="赠送课程" data-testid="offer-gifts" />
        <span v-if="!merchant && !form.merchantId" class="field-hint">请先选择商家</span>
        <span v-else-if="!giftsOn && editing?.giftCourses?.length" class="field-hint">
          保存后新订单不再赠课，已下单的客户不受影响。
        </span>
        <OfferGiftCourses v-if="giftsOn" :key="editing?.offerId ?? form.merchantId"
                          v-model="giftIds" :api="api" :merchant-id="form.merchantId"
                          :initial="editing?.giftCourses ?? []" />
      </el-form-item>
      <el-form-item :label="direct ? '交接方式' : '配送'">
        <el-checkbox v-model="form.expressAvailable">{{ direct ? '商家送达和取回' : '能快递' }}</el-checkbox>
        <span v-if="direct" class="field-hint">填写自提点后也支持到店自提和归还。</span>
        <template v-else>
          <span class="field-label">运费（元）</span>
          <el-input-number v-model="form.shippingFeeYuan" :min="0" :precision="2" :controls="false"
                           :disabled="!form.expressAvailable" style="width: 120px" />
        </template>
      </el-form-item>
      <el-form-item label="自提点" prop="pickupPoint">
        <el-input v-model="form.pickupPoint" :maxlength="L.pickupPoint" show-word-limit
                  :placeholder="form.expressAvailable ? '可空，有自提点才能到店自提' : '未开通配送时必填'" />
      </el-form-item>
      <el-form-item label="供给说明" prop="deliveryNote">
        <el-input v-model="form.deliveryNote" :maxlength="L.note" placeholder="如：东营现货 · 48 小时发货 · 一年保修" />
      </el-form-item>
      <el-form-item label="配送说明" prop="shippingNote">
        <el-input v-model="form.shippingNote" :maxlength="L.note" placeholder="如：东营可买 · 包邮 · 48 小时内发货" />
      </el-form-item>
      <el-form-item label="发货地" prop="fulfilledFrom">
        <el-input v-model="form.fulfilledFrom" :maxlength="L.fulfilledFrom" placeholder="如：示例机器人商家 东营仓" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="submitting" :disabled="stale || missingGifts" @click="submit">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.field-hint {
  margin-left: 8px;
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.field-label {
  margin: 0 8px 0 16px;
  font-size: 13px;
}

.field-warn {
  width: 100%;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-color-danger);
}

.merchant__pay {
  float: right;
  font-size: 12px;
  color: var(--el-color-success);
}

.merchant__pay--off {
  color: var(--el-color-danger);
}
</style>
