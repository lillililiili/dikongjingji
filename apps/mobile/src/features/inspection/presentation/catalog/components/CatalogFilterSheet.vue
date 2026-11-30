<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'

export interface CatalogFilterValue {
  method: string
  availability: string
  priceMode: string
  includesReport: boolean
}

export interface CatalogFilterOption {
  code: string
  label: string
}

const props = defineProps<{
  modelValue: CatalogFilterValue
  serviceMethodOptions?: readonly CatalogFilterOption[]
  availabilityOptions?: readonly CatalogFilterOption[]
  priceModeOptions?: readonly CatalogFilterOption[]
  supportsReportFilter?: boolean
}>()

const emit = defineEmits<{
  close: []
  apply: [value: CatalogFilterValue]
  reset: []
}>()

const draft = ref<CatalogFilterValue>({ ...props.modelValue })
const methodOptions = computed(() => [
  { code: 'ALL', label: '不限' },
  ...(props.serviceMethodOptions ?? []),
])
const availabilityOptions = computed(() => [
  { code: 'ALL', label: '不限' },
  ...(props.availabilityOptions ?? []),
])
const priceOptions = computed(() => [
  { code: 'ALL', label: '不限' },
  ...(props.priceModeOptions ?? []),
])

watch(
  () => props.modelValue,
  (value) => {
    draft.value = { ...value }
  },
  { deep: true },
)

function apply(): void {
  emit('apply', { ...draft.value })
}
</script>

<template>
  <view class="catalog-sheet" @click.self="$emit('close')">
    <section class="catalog-sheet__panel">
      <view class="catalog-sheet__heading">
        <text class="catalog-sheet__title">筛选巡检服务</text>
        <button
          class="catalog-sheet__close"
          data-testid="catalog-filter-close"
          aria-label="关闭筛选"
          @click="$emit('close')"
        >
          <UniIcons type="closeempty" size="24" color="#555a61" />
        </button>
      </view>

      <view class="catalog-sheet__group">
        <text class="catalog-sheet__label">巡检方式</text>
        <view class="catalog-sheet__options">
          <button
            v-for="option in methodOptions"
            :key="option.code"
            class="catalog-sheet__option"
            :data-testid="`catalog-filter-method-${option.code.toLowerCase()}`"
            :class="{
              'catalog-sheet__option--active':
                draft.method === option.code,
            }"
            @click="draft.method = option.code"
          >
            {{ option.label }}
          </button>
        </view>
      </view>

      <view
        v-if="availabilityOptions.length > 1"
        class="catalog-sheet__group"
      >
        <text class="catalog-sheet__label">服务状态</text>
        <view class="catalog-sheet__options">
          <button
            v-for="option in availabilityOptions"
            :key="option.code"
            class="catalog-sheet__option"
            :data-testid="`catalog-filter-availability-${option.code.toLowerCase()}`"
            :class="{
              'catalog-sheet__option--active':
                draft.availability === option.code,
            }"
            @click="draft.availability = option.code"
          >
            {{ option.label }}
          </button>
        </view>
      </view>

      <view class="catalog-sheet__group">
        <text class="catalog-sheet__label">报价方式</text>
        <view class="catalog-sheet__options">
          <button
            v-for="option in priceOptions"
            :key="option.code"
            class="catalog-sheet__option"
            :data-testid="`catalog-filter-price-${option.code.toLowerCase()}`"
            :class="{
              'catalog-sheet__option--active':
                draft.priceMode === option.code,
            }"
            @click="draft.priceMode = option.code"
          >
            {{ option.label }}
          </button>
        </view>
      </view>

      <button
        v-if="supportsReportFilter"
        class="catalog-sheet__report"
        data-testid="catalog-filter-report"
        @click="draft.includesReport = !draft.includesReport"
      >
        <UniIcons
          :type="
            draft.includesReport
              ? 'checkbox-filled'
              : 'circle'
          "
          size="20"
          :color="draft.includesReport ? '#19b866' : '#a8adb4'"
        />
        <text>包含巡检报告</text>
      </button>

      <view class="catalog-sheet__actions">
        <button
          class="catalog-sheet__button catalog-sheet__button--secondary"
          data-testid="catalog-filter-reset"
          @click="$emit('reset')"
        >
          重置
        </button>
        <button
          class="catalog-sheet__button catalog-sheet__button--primary"
          data-testid="catalog-filter-apply"
          @click="apply"
        >
          查看结果
        </button>
      </view>
    </section>
  </view>
</template>

<style scoped>
.catalog-sheet {
  position: fixed;
  z-index: 50;
  inset: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(18, 21, 25, 0.38);
}

.catalog-sheet__panel {
  width: 100%;
  max-width: 600px;
  max-height: 80vh;
  overflow-y: auto;
  padding:
    18px
    18px
    calc(18px + env(safe-area-inset-bottom));
  border-radius: 18px 18px 0 0;
  background: #ffffff;
  box-sizing: border-box;
}

.catalog-sheet__heading {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  align-items: center;
}

.catalog-sheet__title {
  grid-column: 2;
  color: #23262b;
  font-size: 18px;
  font-weight: 750;
  text-align: center;
}

.catalog-sheet__close {
  grid-column: 3;
  display: flex;
  width: 44px;
  height: 44px;
  padding: 0;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
}

.catalog-sheet__close::after,
.catalog-sheet__option::after,
.catalog-sheet__report::after,
.catalog-sheet__button::after {
  border: 0;
}

.catalog-sheet__group {
  margin-top: 20px;
}

.catalog-sheet__label {
  color: #35393f;
  font-size: 14px;
  font-weight: 650;
}

.catalog-sheet__options {
  display: grid;
  margin-top: 10px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}

.catalog-sheet__option {
  overflow: hidden;
  height: 44px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: #4c5158;
  background: #f5f6f7;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.catalog-sheet__option--active {
  border-color: #ffb37c;
  color: #ff5a00;
  background: #fff5ed;
  font-weight: 650;
}

.catalog-sheet__report {
  display: flex;
  width: 100%;
  min-height: 44px;
  margin-top: 16px;
  padding: 0;
  align-items: center;
  gap: 8px;
  border: 0;
  color: #444950;
  background: transparent;
  font-size: 14px;
  text-align: left;
}

.catalog-sheet__actions {
  display: grid;
  margin-top: 16px;
  grid-template-columns: 1fr 1.6fr;
  gap: 10px;
}

.catalog-sheet__button {
  height: 46px;
  border-radius: 24px;
  font-size: 15px;
  font-weight: 650;
}

.catalog-sheet__button--secondary {
  border: 1px solid #dfe2e6;
  color: #4d5259;
  background: #ffffff;
}

.catalog-sheet__button--primary {
  border: 1px solid #ff5a00;
  color: #ffffff;
  background: #ff5a00;
}
</style>
