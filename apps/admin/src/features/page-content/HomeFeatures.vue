<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { confirmAction } from '@/core/ui/feedback'
import PageSection from '@/core/ui/PageSection.vue'
import { useCityNames } from '@/core/ui/use-city-names'
import CityPicker from '@/features/content/components/CityPicker.vue'
import CarouselPreview from './CarouselPreview.vue'
import { displayTitle, promotionError, promotions, type Promotion } from './promotions'

const route = useRoute()
const { cityName } = useCityNames()
const city = ref(/^\d{6}$/.test(String(route.query.cityCode)) ? String(route.query.cityCode) : '')
const rows = ref<Promotion[]>([])
const loading = ref(false)
const saving = ref(false)
const problem = ref('')
const fixed = computed(() => rows.value.find(row => row.live?.pinned))
const visible = computed(() => fixed.value && !fixed.value.issue ? fixed.value
  : rows.value.find(row => row.state === 'LIVE' && !row.issue))
const editor = computed(() => ({
  name: fixed.value ? 'home-carousel-edit' : 'home-carousel-new',
  params: fixed.value ? { city: city.value, id: fixed.value.id } : {},
  query: { cityCode: city.value, slot: 'first' },
}))
let version = 0

async function refresh() {
  const request = ++version
  rows.value = []
  problem.value = ''
  loading.value = !!city.value
  if (!city.value) return
  try {
    const result = await promotions.order(city.value)
    if (version === request) rows.value = result.items
  } catch (error) {
    if (version === request) problem.value = promotionError(error)
  } finally {
    if (version === request) loading.value = false
  }
}
watch(city, refresh, { immediate: true })

async function offline() {
  const row = fixed.value
  if (!row || saving.value) return
  saving.value = true
  try {
    if (!await confirmAction({ title: '下线固定首图', danger: true, confirmText: '确认下线',
      message: cityName(row.cityCode) + '将恢复按轮播排期展示，已发布版本仍可在轮播排期中恢复。' })) return
    await promotions.offline(row)
    await refresh()
  } catch (error) {
    problem.value = promotionError(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection title="推荐页管理" description="按城市设置客户首页第一张轮播，其余轮播沿用排期。">
    <div class="tools">
      <CityPicker v-model="city" :disabled="saving" placeholder="选择投放城市" />
      <router-link :to="{ name: 'home-carousel', query: { cityCode: city || undefined } }">轮播排期与草稿</router-link>
    </div>
    <el-alert v-if="problem" type="error" :closable="false" :title="problem">
      <el-button link type="primary" @click="refresh">重新加载</el-button>
    </el-alert>
    <el-empty v-else-if="!city" description="选择城市后查看客户首页的展示内容" />
    <el-skeleton v-else-if="loading" animated :rows="5" />
    <div v-else class="workspace">
      <div>
        <h2>{{ cityName(city) }} · 固定首图</h2>
        <h3 v-if="fixed?.live">{{ displayTitle(fixed.live) }}</h3>
        <p v-else>尚未配置固定首图，当前按轮播排期展示。</p>
        <el-alert v-if="fixed?.issue" type="warning" :closable="false" :title="fixed.issue" />
        <p v-if="fixed?.hasDraft">有未发布的修改，客户仍看到已发布版本。</p>
        <div class="tools">
          <el-button type="primary" :disabled="saving" @click="$router.push(editor)">{{ fixed ? '编辑首图' : '设置固定首图' }}</el-button>
          <el-button v-if="fixed" :loading="saving" @click="offline">下线首图</el-button>
        </div>
        <p>每城最多同时展示 12 张。固定首图下线或推广对象失效时，下一张有效轮播自动排到首位。</p>
      </div>
      <div>
        <h2>当前首图预览</h2>
        <CarouselPreview v-if="visible?.live" :content="visible.live" :city="city" :city-name="cityName(city)" :target-name="visible.liveTargetName || ''" />
        <el-empty v-else description="暂无可展示的轮播" />
      </div>
    </div>
  </PageSection>
</template>

<style scoped>
.tools { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin: 16px 0; }
.workspace { display: grid; grid-template-columns: 1fr minmax(320px, 48%); gap: 28px; border-top: 1px solid var(--admin-border); }
h2 { font-size: 17px; margin: 22px 0; }
p { color: var(--admin-text-secondary); max-width: 32em; line-height: 1.8; }
@media (max-width: 960px) { .workspace { grid-template-columns: minmax(0, 1fr); } }
</style>
