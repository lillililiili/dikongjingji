<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { formatYuan } from '@/core/ui/money'
import type { CatalogApi, GiftCourse } from './catalog-api'

const props = defineProps<{ api: CatalogApi; merchantId: string; initial: GiftCourse[] }>()
const ids = defineModel<string[]>({ required: true })
const choices = ref<GiftCourse[]>([...props.initial])
const loading = ref(false)
const failed = ref(false)
const more = ref(false)
const unlisted = computed(() => choices.value.some((c) => ids.value.includes(c.courseId) && !c.listed))
let keyword = ''
let page = 0
let request = 0

async function load(query: string, next = 1): Promise<void> {
  const seq = ++request
  keyword = query
  loading.value = true
  failed.value = false
  if (next === 1) {
    page = 0
    more.value = false
    choices.value = choices.value.filter((c) => ids.value.includes(c.courseId))
  }
  try {
    const rows = await props.api.giftCourses(props.merchantId, query, next)
    if (seq !== request) return
    const unique = new Map(choices.value.map((c) => [c.courseId, c]))
    for (const row of rows) unique.set(row.courseId, row)
    choices.value = [...unique.values()]
    more.value = rows.length === 20
    page = next
  } catch {
    if (seq === request) failed.value = true
  } finally {
    if (seq === request) loading.value = false
  }
}

onMounted(() => load(''))
</script>

<template>
  <div class="gift-courses">
    <el-select v-model="ids" multiple :multiple-limit="10" filterable remote :remote-method="load"
               :reserve-keyword="false" :loading="loading" data-testid="gift-courses"
               placeholder="搜索并选择本商家的已上架录播课" no-data-text="该商家暂无已上架的录播课">
      <el-option v-for="item in choices" :key="item.courseId" :value="item.courseId"
                 :label="item.title" :disabled="!item.listed && !ids.includes(item.courseId)">
        {{ item.title }} · {{ !item.listed ? '已下架' : item.priceAmountMinor == null ? '仅赠送' : formatYuan(item.priceAmountMinor) }}
      </el-option>
      <template v-if="more" #footer>
        <el-button link type="primary" :loading="loading" @click="load(keyword, page + 1)">加载更多</el-button>
      </template>
    </el-select>
    <div v-if="failed" class="warning">
      课程加载失败 <el-button type="primary" link @click="load(keyword, page + 1)">重试</el-button>
    </div>
    <div v-if="unlisted" class="warning">已下架的课程暂停赠送，重新上架后恢复。</div>
    <div>本条供给最多选 10 门，客户确认收货或完成自提后自动开通。</div>
  </div>
</template>

<style scoped>
.gift-courses { width: 100%; color: var(--el-text-color-secondary); font-size: 12px; line-height: 22px; }
.gift-courses .el-select { margin: 4px 0; }
.warning { color: var(--el-color-warning-dark-2); }
</style>
