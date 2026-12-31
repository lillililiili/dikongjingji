<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { displayMediaUrl } from '@/core/ui/media-url'
import CityDirectoryField from '@/core/ui/CityDirectoryField.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import { PRODUCT_SCENES, type MallPriceUnit } from './catalog-api'

interface Item {
  productId: string
  name: string
  brand: string | null
  model: string | null
  coverImage: { url: string } | null
  price: { fromAmountMinor: number | null; unit: MallPriceUnit | null; multiplePrices: boolean }
}
const visible = defineModel<boolean>({ required: true })
const city = ref('')
const scene = ref('')
const local = ref(false)
const page = ref(1)
const limit = 8
const items = ref<Item[]>([])
const total = ref(0)
const working = ref(false)
const error = ref('')
const { closedCityStatus } = useCityNames()
const national = computed(() => !!city.value && !!closedCityStatus(city.value))
let revision = 0

async function load() {
  const token = ++revision
  items.value = []
  total.value = 0
  error.value = ''
  working.value = false
  if (!visible.value || !city.value) return
  working.value = true
  try {
    const result = await http.get<{ items: Item[]; total: number }>('/api/v1/mall/products', {
      cityCode: city.value, shelf: national.value ? 'NATIONWIDE' : local.value ? 'LOCAL' : 'CITY',
      scene: scene.value || undefined, page: page.value, size: limit,
    })
    if (token !== revision) return
    items.value = result.items
    total.value = result.total
  } catch (e) {
    if (token === revision) error.value = errorMessage(e)
  } finally {
    if (token === revision) working.value = false
  }
}
watch([city, scene, local, national, visible], () => {
  page.value = 1
  void load()
})
function changePage(n: number) {
  page.value = n
  void load()
}
function priceTag(price: Item['price']) {
  if (price.fromAmountMinor == null) return '询价'
  const unit = price.unit === 'DAY' ? '/天' : price.unit === 'HALF_DAY' ? '/半天' : ''
  return '¥' + (price.fromAmountMinor / 100).toLocaleString('zh-CN') + unit + (price.multiplePrices ? '起' : '')
}
</script>

<template>
  <el-dialog v-model="visible" title="场景选机预览" width="min(840px, 96vw)" destroy-on-close>
    <el-form inline>
      <el-form-item label="城市">
        <CityDirectoryField v-slot="{ options, ready }" :selected-codes="city ? [city] : []">
          <el-cascader v-model="city" :options="options" :props="{ emitPath: false }" :disabled="!ready"
            placeholder="输入城市名" filterable :show-all-levels="false" />
        </CityDirectoryField>
      </el-form-item>
      <el-form-item label="场景">
        <el-select v-model="scene" clearable placeholder="全部场景" style="width: 145px">
          <el-option v-for="name in PRODUCT_SCENES" :key="name" :label="name" :value="name" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <span v-if="national">全国发货</span>
        <el-checkbox v-else v-model="local">仅本地好物</el-checkbox>
      </el-form-item>
    </el-form>
    <div v-if="!city">选择城市，查看客户在商城能买到的商品。</div>
    <div v-else-if="error" role="alert">{{ error }} <el-button link type="primary" @click="load">重试</el-button></div>
    <template v-else>
      <el-table v-loading="working" :data="items" row-key="productId" max-height="445" empty-text="当前条件暂无在售商品">
        <el-table-column label="商品" min-width="220">
          <template #default="{ row }">
            <div class="item">
              <img v-if="row.coverImage" :src="displayMediaUrl(row.coverImage.url)" alt=""/>
              <span>{{ row.name }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="品牌 / 型号" min-width="160">
          <template #default="{ row }">{{ [row.brand, row.model].filter(Boolean).join(' / ') || '—' }}</template>
        </el-table-column>
        <el-table-column label="展示价格" width="155">
          <template #default="{ row }">{{ priceTag(row.price) }}</template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="total" :page-size="limit" :current-page="page" :total="total" layout="total, prev, pager, next"
        @current-change="changePage" />
    </template>
  </el-dialog>
</template>

<style scoped>
.item { display: flex; align-items: center; gap: 10px; }
.item img { width: 48px; height: 48px; object-fit: cover; border-radius: 6px; }
.el-pagination { justify-content: flex-end; margin-top: 14px; }
</style>
