<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Rank } from '@element-plus/icons-vue'
import MediaPreview from '@/core/ops/MediaPreview.vue'
import { confirmAction } from '@/core/ui/feedback'
import { useCityNames } from '@/core/ui/use-city-names'
import CityPicker from '@/features/content/components/CityPicker.vue'
import { displayTitle, promotionError, promotions, stateLabel, type Promotion } from './promotions'

const props = withDefaults(defineProps<{
  city?: string
  cityName?: string
  suggestedCities?: Array<{ code: string; name: string }>
}>(), {
  city: '',
  cityName: '',
  suggestedCities: () => [],
})

const emit = defineEmits<{ close: []; saved: [] }>()
const { cityName: resolveCityName } = useCityNames()

const activeCity = ref(props.city || props.suggestedCities[0]?.code || '')
const rows = ref<Promotion[]>([])
const initial = ref<string[]>([])
// 置顶只改变播放优先级，保存时保留原来的普通排序位置。
let pinnedIndex = -1
const changed = computed(() => rows.value.length === initial.value.length && rows.value.some((r, i) => r.id !== initial.value[i]))
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const dragId = ref('')
let loadSeq = 0

const activeCityLabel = computed(() => {
  if (!activeCity.value) return ''
  if (activeCity.value === props.city && props.cityName) return props.cityName
  const matched = props.suggestedCities.find(item => item.code === activeCity.value)
  return matched?.name || resolveCityName(activeCity.value)
})

const dialogTitle = computed(() => (activeCityLabel.value ? `${activeCityLabel.value} · 播放顺序` : '调整轮播播放顺序'))

async function load(): Promise<void> {
  const targetCity = activeCity.value
  const seq = ++loadSeq
  error.value = ''
  if (!targetCity) {
    rows.value = []
    initial.value = []
    loading.value = false
    return
  }
  loading.value = true
  try {
    const result = await promotions.order(targetCity)
    if (seq !== loadSeq) return
    const ordered = result.items.slice()
    pinnedIndex = ordered.findIndex(r => r.live?.pinned)
    if (pinnedIndex > 0) ordered.unshift(...ordered.splice(pinnedIndex, 1))
    rows.value = ordered
    initial.value = ordered.map(r => r.id)
  } catch (e) {
    if (seq !== loadSeq) return
    rows.value = []
    initial.value = []
    error.value = promotionError(e)
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

onMounted(load)

async function selectCity(nextCity: string): Promise<void> {
  if (saving.value || nextCity === activeCity.value) return
  if (changed.value) {
    const ok = await confirmAction({
      title: '切换排序城市',
      message: `「${activeCityLabel.value || activeCity.value}」调整后的顺序尚未保存，切换城市将放弃本次修改，是否继续？`,
      confirmText: '放弃并切换',
    })
    if (!ok) return
  }
  activeCity.value = nextCity
  await load()
}

function move(from: number, to: number): void {
  if (saving.value || loading.value || from === to || !rows.value[from] || !rows.value[to]) return
  if (rows.value[from]?.live?.pinned || rows.value[to]?.live?.pinned) return
  const [row] = rows.value.splice(from, 1)
  if (row) rows.value.splice(to, 0, row)
}

function drag(event: DragEvent, id: string): void {
  dragId.value = id
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
  }
}

function drop(i: number): void {
  move(rows.value.findIndex(r => r.id === dragId.value), i)
  dragId.value = ''
}

async function save(): Promise<void> {
  if (!activeCity.value || !changed.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const order = rows.value.slice()
    if (pinnedIndex > 0) order.splice(pinnedIndex, 0, ...order.splice(0, 1))
    await promotions.saveOrder(activeCity.value, order)
    ElMessage.success(`${activeCityLabel.value || '当前城市'}播放顺序已保存`)
    emit('saved')
  } catch (e) {
    error.value = promotionError(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="true"
    :title="dialogTitle"
    width="min(660px, 96vw)"
    :close-on-click-modal="false"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    @close="emit('close')"
  >
    <div class="order-city-bar">
      <div class="order-city-picker">
        <span class="order-city-label">排序城市</span>
        <CityPicker
          :model-value="activeCity"
          :known-name="activeCityLabel || null"
          :clearable="false"
          :disabled="saving"
          placeholder="请选择要排序的城市"
          width="210px"
          @update:model-value="selectCity"
        />
      </div>
      <div v-if="suggestedCities.length > 0" class="order-city-quick" aria-label="列表已有城市快捷切换">
        <span class="order-city-quick-label">快捷切换：</span>
        <el-check-tag
          v-for="item in suggestedCities"
          :key="item.code"
          :checked="activeCity === item.code"
          class="order-city-tag"
          @change="selectCity(item.code)"
        >
          {{ item.name }}
        </el-check-tag>
      </div>
    </div>

    <el-alert v-if="error" type="error" class="order-error" :title="error" :closable="false" show-icon>
      <el-button link type="primary" @click="load">重新读取顺序</el-button>
    </el-alert>

    <div v-loading="loading" class="order-body">
      <template v-if="!activeCity">
        <el-empty description="轮播按城市独立播放，请先在上方选择一个城市" />
      </template>
      <template v-else-if="rows.length">
        <p>拖动或点击「上移」「下移」调整顺序。未到开始时间的轮播会在到点后加入播放。<template v-if="rows[0]?.live?.pinned">要移动第一张，请先回到列表取消置顶。</template></p>
        <ol aria-label="轮播的播放顺序">
          <li
            v-for="(r, i) in rows"
            :key="r.id"
            :draggable="!saving && !r.live?.pinned"
            @dragstart="drag($event, r.id)"
            @dragover.prevent
            @drop.prevent="drop(i)"
            @dragend="dragId = ''"
          >
            <el-icon v-if="!r.live?.pinned" class="handle"><Rank /></el-icon>
            <span class="order-number">{{ i + 1 }}</span>
            <MediaPreview :url="(r.live || r.draft).imageUrl" :width="60" :height="36" />
            <div class="order-title">
              <strong>{{ displayTitle(r.live || r.draft) }}</strong>
              <small>{{ stateLabel(r) }}</small>
            </div>
            <el-tag v-if="r.live?.pinned" size="small">已置顶</el-tag>
            <div v-else class="order-buttons">
              <el-button link :disabled="!i || rows[i - 1]?.live?.pinned || saving" @click="move(i, i - 1)">上移</el-button>
              <el-button link :disabled="i === rows.length - 1 || saving" @click="move(i, i + 1)">下移</el-button>
            </div>
          </li>
        </ol>
      </template>
      <el-empty v-else-if="!loading && !error" :description="`「${activeCityLabel}」暂无展示中或待开始的轮播`" />
    </div>

    <template #footer>
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="saving" :disabled="!activeCity || !changed || loading" @click="save">保存顺序</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.order-city-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  margin-bottom: 14px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--el-fill-color-lighter, #f7f9fc);
  border: 1px solid var(--admin-border-subtle, #ebeef5);
}
.order-city-picker {
  display: flex;
  align-items: center;
  gap: 8px;
}
.order-city-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--admin-heading, #1f2937);
  white-space: nowrap;
}
.order-city-quick {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.order-city-quick-label {
  font-size: 12px;
  color: var(--admin-text-secondary, #6b7280);
}
.order-city-tag {
  font-weight: 500;
}
.order-error {
  margin-bottom: 12px;
}
.order-body {
  min-height: 148px;
  max-height: 60vh;
  overflow-y: auto;
}
.order-body p {
  margin: 0 0 12px;
  color: var(--admin-text-secondary);
  font-size: 13px;
}
.order-body ol {
  list-style: none;
  padding: 0;
  margin: 0;
}
.order-body li {
  display: flex;
  align-items: center;
  gap: 10px;
  border-top: 1px solid var(--admin-border-subtle);
  padding: 9px 4px;
}
.order-body .handle {
  cursor: grab;
  color: var(--admin-text-secondary);
}
.order-number {
  min-width: 18px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: var(--admin-text-secondary);
}
.order-title {
  min-width: 0;
  flex: 1;
  display: grid;
  gap: 3px;
}
.order-title strong {
  word-break: break-word;
  font-weight: 500;
}
.order-title small {
  color: var(--admin-text-secondary);
}
.order-buttons {
  flex: none;
}
</style>
