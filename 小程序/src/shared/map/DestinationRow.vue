<script setup lang="ts">
import LineIcon from '@/shared/ui/LineIcon.vue'
import type { Destination } from './destination'
import { chooseNavigation, viewDestination } from './destination-actions'

defineProps<{
  label: string
  testId: string
  place: Destination & { arrivalNote?: string | null }
}>()
</script>

<template>
  <view class="destination-row">
    <text class="destination-row__label">{{ label }}</text>
    <button class="destination-row__place" :data-testid="`${testId}-map`" @click="viewDestination(place)">
      <text>{{ place.name }}</text>
      <text class="destination-row__address" :data-testid="`${testId}-address`">{{ place.address }}</text>
      <text v-if="place.arrivalNote" class="destination-row__address">{{ place.arrivalNote }}</text>
    </button>
    <button class="destination-row__action" :data-testid="`${testId}-navigate`" :aria-label="`导航到${label}`"
            @click="chooseNavigation(place)">
      <LineIcon name="navigate" :size="16" color="#536178" /><text>导航</text>
    </button>
    <slot />
  </view>
</template>

<style scoped>
.destination-row {
  display: flex;
  width: 100%;
  min-height: 62px;
  padding: 8px 0;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  font-size: 14px;
  line-height: 20px;
}
.destination-row__label {
  flex: 0 0 auto;
  width: 68px;
  color: #627187;
}
.destination-row__place, .destination-row__action {
  display: flex;
  min-height: 44px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  justify-content: center;
}
.destination-row__place::after, .destination-row__action::after { border: 0; }
.destination-row__place {
  min-width: 0;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  text-align: left;
  overflow-wrap: anywhere;
}
.destination-row__address { color: #627187; font-size: 12px; line-height: 17px; }
.destination-row__action {
  flex: none;
  min-width: 44px;
  align-items: center;
  gap: 2px;
  color: #435670;
  font-size: 12px;
}
</style>
