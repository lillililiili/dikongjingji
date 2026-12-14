<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

import type {
  CatalogCategoryOption,
  CatalogFilterValue,
} from '../model/inspection-catalog'

const props = defineProps<{
  modelValue: CatalogFilterValue
  /** The inspection methods the city's services use, from the server. */
  methods: readonly CatalogCategoryOption[]
  showReport: boolean
}>()

const emit = defineEmits<{
  close: []
  apply: [value: CatalogFilterValue]
  reset: []
}>()

const draft = ref<CatalogFilterValue>({ ...props.modelValue })
const methodOptions = computed(() => [
  { value: 'ALL', label: '不限' },
  ...props.methods.map((method) => ({ value: method.code, label: method.label })),
])
const PRICE_OPTIONS: Array<{
  value: CatalogFilterValue['priceMode']
  label: string
}> = [
  { value: 'ALL', label: '不限' },
  { value: 'FIXED', label: '明确价格' },
  { value: 'PROJECT_QUOTE', label: '按项目报价' },
]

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

function reset(): void {
  draft.value = {
    method: 'ALL',
    priceMode: 'ALL',
    includesReport: false,
  }
  emit('reset')
}
</script>

<template>
  <view class="catalog-sheet" @click.self="$emit('close')">
    <section
      class="catalog-sheet__panel"
      role="dialog"
      aria-modal="true"
      aria-label="筛选巡检服务"
    >
      <view class="catalog-sheet__grabber" aria-hidden="true" />
      <view class="catalog-sheet__heading">
        <text class="catalog-sheet__title">筛选巡检服务</text>
        <button
          class="catalog-sheet__close"
          data-testid="catalog-filter-close"
          aria-label="关闭筛选"
          @click="$emit('close')"
        >
          <LineIcon name="close" :size="20" color="#536178" :stroke-width="2" />
        </button>
      </view>

      <view class="catalog-sheet__group">
        <text class="catalog-sheet__label">巡检方式</text>
        <view class="catalog-sheet__options">
          <button
            v-for="option in methodOptions"
            :key="option.value"
            class="catalog-sheet__option"
            :class="{
              'catalog-sheet__option--active':
                draft.method === option.value,
            }"
            :data-testid="`catalog-filter-method-${option.value.toLowerCase()}`"
            :aria-pressed="draft.method === option.value ? 'true' : 'false'"
            @click="draft.method = option.value"
          >
            {{ option.label }}
          </button>
        </view>
      </view>

      <view class="catalog-sheet__group">
        <text class="catalog-sheet__label">报价方式</text>
        <view class="catalog-sheet__options">
          <button
            v-for="option in PRICE_OPTIONS"
            :key="option.value"
            class="catalog-sheet__option"
            :class="{
              'catalog-sheet__option--active':
                draft.priceMode === option.value,
            }"
            :data-testid="`catalog-filter-price-${option.value.toLowerCase()}`"
            :aria-pressed="draft.priceMode === option.value ? 'true' : 'false'"
            @click="draft.priceMode = option.value"
          >
            {{ option.label }}
          </button>
        </view>
      </view>

      <button
        v-if="showReport"
        class="catalog-sheet__report"
        :class="{ 'catalog-sheet__report--active': draft.includesReport }"
        data-testid="catalog-filter-report"
        :aria-pressed="draft.includesReport ? 'true' : 'false'"
        @click="draft.includesReport = !draft.includesReport"
      >
        <text class="catalog-sheet__report-label">包含巡检报告</text>
        <!-- Board InspCatalog: a 44×26 switch, orange when on. -->
        <view
          :class="['catalog-sheet__switch', { 'catalog-sheet__switch--on': draft.includesReport }]"
          role="switch"
          :aria-checked="draft.includesReport ? 'true' : 'false'"
        >
          <view class="catalog-sheet__switch-knob" />
        </view>
      </button>

      <view class="catalog-sheet__actions">
        <button
          class="catalog-sheet__button catalog-sheet__button--secondary"
          data-testid="catalog-filter-reset"
          @click="reset"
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
/* Sizes and colours align with the 2026-11-14 prototype board InspCatalog and ProServiceFilterSheet. */
.catalog-sheet {
  position: fixed;
  z-index: 900;
  inset: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(15, 23, 42, 0.45);
  animation: catalog-sheet-fade 0.18s ease-out;
}

button {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.2;
}

button::after {
  border: 0;
}

.catalog-sheet__panel {
  width: 100%;
  max-width: 600px;
  padding:
    10px
    16px
    calc(22px + env(safe-area-inset-bottom));
  border-radius: 20px 20px 0 0;
  color: #202c42;
  background: #ffffff;
  box-shadow: 0 -10px 32px rgba(15, 23, 42, 0.14);
  box-sizing: border-box;
  animation: catalog-sheet-rise 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.catalog-sheet__grabber {
  width: 36px;
  height: 4px;
  margin: 0 auto 4px;
  border-radius: 999px;
  background: #dfe5ee;
}

.catalog-sheet__heading {
  display: flex;
  margin-right: -10px;
  padding-bottom: 8px;
  align-items: center;
  border-bottom: 1px solid #f1f4f9;
}

.catalog-sheet__title {
  color: #202c42;
  font-size: 18px;
  font-weight: 700;
  line-height: 25px;
}

.catalog-sheet__close {
  display: flex;
  width: 44px;
  height: 44px;
  margin: 0 0 0 auto;
  padding: 0;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
}

.catalog-sheet__close:active {
  background: #f4f6fa;
}

.catalog-sheet__group {
  display: flex;
  margin-top: 16px;
  flex-direction: column;
  gap: 10px;
}

.catalog-sheet__label {
  color: #202c42;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
}

.catalog-sheet__options {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.catalog-sheet__option {
  display: flex;
  width: 100%;
  height: 44px;
  margin: 0;
  padding: 0 6px;
  align-items: center;
  justify-content: center;
  border: 1px solid #eef2f7;
  border-radius: 10px;
  color: #2b364a;
  background: #f4f6fa;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
  box-sizing: border-box;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease,
    color 0.16s ease,
    box-shadow 0.16s ease;
}

.catalog-sheet__option:active {
  transform: scale(0.98);
}

.catalog-sheet__option--active {
  border-color: #ff6a00;
  color: #d94f00;
  background: #fff6ef;
  box-shadow: 0 2px 8px rgba(255, 106, 0, 0.08);
  font-weight: 600;
}

.catalog-sheet__report {
  display: flex;
  width: 100%;
  min-height: 48px;
  margin: 16px 0 0;
  padding: 10px 14px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid #eef2f7;
  border-radius: 12px;
  color: #202c42;
  background: #f7f9fc;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  text-align: left;
  box-sizing: border-box;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease;
}

.catalog-sheet__report--active {
  border-color: #ffd6b8;
  background: #fffaf5;
}

.catalog-sheet__report-label {
  min-width: 0;
  flex: 1;
}

.catalog-sheet__switch {
  display: flex;
  width: 44px;
  height: 26px;
  flex: none;
  padding: 2px;
  justify-content: flex-start;
  border-radius: 13px;
  background: #c9d3e1;
  box-sizing: border-box;
  transition: background-color 0.18s ease;
}

.catalog-sheet__switch--on {
  justify-content: flex-end;
  background: #ff6a00;
}

.catalog-sheet__switch-knob {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.22);
}

.catalog-sheet__actions {
  display: flex;
  margin-top: 22px;
  padding-top: 14px;
  align-items: center;
  gap: 12px;
  border-top: 1px solid #f1f4f9;
}

.catalog-sheet__button {
  display: flex;
  height: 46px;
  margin: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  font-size: 15px;
  box-sizing: border-box;
}

.catalog-sheet__button:active {
  opacity: 0.9;
  transform: scale(0.99);
}

.catalog-sheet__button--secondary {
  width: 112px;
  flex: 0 0 112px;
  border: 1px solid #cfd7e3;
  color: #202c42;
  background: #ffffff;
  font-weight: 500;
}

.catalog-sheet__button--primary {
  width: auto;
  flex: 1 1 auto;
  border: 0;
  color: #ffffff;
  background: linear-gradient(135deg, #ff7a1a 0%, #ff5a00 100%);
  box-shadow: 0 6px 16px rgba(255, 90, 0, 0.22);
  font-weight: 600;
}

@keyframes catalog-sheet-fade {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes catalog-sheet-rise {
  from {
    transform: translateY(24px);
  }

  to {
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .catalog-sheet,
  .catalog-sheet__panel,
  .catalog-sheet__option,
  .catalog-sheet__report,
  .catalog-sheet__switch {
    animation: none;
    transition: none;
  }
}
</style>
