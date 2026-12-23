<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Download } from '@element-plus/icons-vue'
import CityPicker from '@/features/content/components/CityPicker.vue'
import { promotionPages } from '../../../../../packages/promotion-qr'
import {
  checkDestination, productCities, promotionError, promotionFilename, promotionImage,
  type City, type Promotion,
} from './promotion'

const props = defineProps<{ target: Promotion; link?: boolean; disabled?: boolean }>()
const subject = computed(() => promotionPages[props.target.kind].subject)
const open = ref(false)
const pending = ref(false)
const error = ref('')
const png = ref('')
const payload = ref('')
const city = ref('')
const cities = ref<City[]>([])
const chooseAny = ref(false)
let request: AbortController | undefined

function reset() {
  request?.abort()
  pending.value = false
  png.value = ''
  payload.value = ''
  error.value = ''
}

async function prepare(reload: boolean) {
  reset()
  const controller = new AbortController()
  request = controller
  const signal = controller.signal
  const target = props.target
  pending.value = true
  try {
    if (reload) {
      const previous = city.value
      city.value = target.cityCode || ''
      cities.value = []
      chooseAny.value = false
      if (target.loadSupply) {
        const supply = await target.loadSupply()
        if (signal.aborted) return
        const { cities: options, nationwide } = productCities(supply)
        if (!nationwide && !options.length) throw new Error('当前城市没有启用的供给，请先核对规格和供给。')
        chooseAny.value = nationwide
        cities.value = options
        city.value = previous && (nationwide || options.some(item => item.code === previous)) ? previous : options[0]?.code || ''
      } else if (target.kind === 'MERCHANT') {
        chooseAny.value = !city.value
        if (chooseAny.value) city.value = previous
      } else if (!city.value) throw new Error('请核对活动或场馆的城市。')
    }
    if (!city.value) return
    const text = await checkDestination(target, city.value, signal)
    if (signal.aborted) return
    png.value = promotionImage(text)
    payload.value = text
  } catch (failure) {
    if (!signal.aborted) error.value = promotionError(failure)
  } finally {
    if (!signal.aborted) pending.value = false
  }
}

function selectCity(code: string) {
  city.value = code
  void prepare(false)
}

function show() {
  open.value = true
  city.value = ''
  void prepare(true)
}

watch(() => [props.target.id, props.target.cityCode, props.disabled] as const, (next, old) => {
  if (next.some((value, index) => value !== old[index])) open.value = false
})
watch(open, value => { if (!value) reset() })
onBeforeUnmount(reset)
</script>

<template>
  <el-button :link="link" :plain="!link" type="primary" :disabled="disabled"
             :data-testid="'qr-' + target.kind" @click="show">{{ subject }}二维码</el-button>
  <el-dialog v-if="open" v-model="open" :title="subject + '二维码'" width="min(412px, 94vw)" align-center
             append-to-body destroy-on-close class="promotion-dialog">
    <section class="promotion" data-testid="promotion-dialog">
      <h3>{{ target.name }}</h3>
      <div v-if="chooseAny || cities.length > 1" class="city">
        <span>推广城市</span>
        <CityPicker v-if="chooseAny" :model-value="city" :clearable="false" width="100%"
                    placeholder="选择扫码后展示的城市" @update:model-value="selectCity" />
        <el-select v-else :model-value="city" aria-label="推广城市" @change="selectCity">
          <el-option v-for="item in cities" :key="item.code" :value="item.code" :label="item.name" />
        </el-select>
      </div>
      <span v-else-if="city" class="muted">{{ target.cityName || cities[0]?.name || city }}</span>
      <div v-if="pending" class="feedback" role="status">正在核对客户页面…</div>
      <div v-else-if="error" class="feedback" role="alert">
        {{ error }}<el-button type="primary" link @click="prepare(true)">重试</el-button>
      </div>
      <template v-else-if="png">
        <img class="qr" :src="png" :alt="target.name + '的' + subject + '二维码'" data-testid="promotion-image" />
        <div class="muted">用百工智汇 App 首页「扫一扫」{{ target.kind === 'MERCHANT' ? '进入店铺' : '查看' + subject }}</div>
        <a v-if="payload.startsWith('http')" :href="payload" target="_blank" rel="noopener noreferrer">打开客户页面</a>
        <div v-if="target.kind === 'ACTIVITY' || target.kind === 'VENUE'" class="muted">此码仅用于推广，现场核销请出示个人凭证。</div>
      </template>
      <div v-else class="feedback" role="status">选择城市后生成二维码</div>
    </section>
    <template #footer>
      <el-button @click="open = false">关闭</el-button>
      <a v-if="png" class="download el-button el-button--primary" :href="png" :download="promotionFilename(target, city)"
         data-testid="promotion-download"><el-icon><Download /></el-icon>下载 PNG</a>
    </template>
  </el-dialog>
</template>

<style scoped>
.promotion { display: flex; flex-direction: column; align-items: center; gap: 12px; white-space: normal; text-align: center; }
.promotion h3 { font-size: 17px; line-height: 1.5; margin: 0; max-width: 100%; overflow-wrap: anywhere; color: var(--el-text-color-primary); }
.city { display: grid; align-items: center; gap: 12px; width: 100%; grid-template-columns: auto minmax(0, 1fr); }
.qr { border: 1px solid var(--el-border-color-lighter); width: min(248px, 100%); aspect-ratio: 1; image-rendering: pixelated; }
.feedback { min-height: 124px; display: flex; align-items: center; justify-content: center; gap: 8px; flex-direction: column; }
.muted { font-size: 13px; line-height: 1.5; color: var(--el-text-color-regular); }
.download { text-decoration: none; gap: 6px; }
</style>
