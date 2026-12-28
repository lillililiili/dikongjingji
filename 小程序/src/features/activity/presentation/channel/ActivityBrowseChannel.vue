<script setup lang="ts">
import { ref, watch } from 'vue'

import { ACTIVITY_PREVIEW_ENABLED } from '../../application/activity-preview'
import { EXPERIENCE_PREVIEW_ENABLED } from '@/features/experience/application/experience-preview'
import VenueChannel from '@/features/experience/presentation/channel/VenueChannel.vue'
import ActivityChannel from './ActivityChannel.vue'

type Section = 'ACTIVITY' | 'VENUE'
const props = defineProps<{ active: boolean; cityCode: string; section: Section }>()
const emit = defineEmits<{ select: [section: Section] }>()
const activityList = ref<InstanceType<typeof ActivityChannel> | null>(null)
const venueList = ref<InstanceType<typeof VenueChannel> | null>(null)
const openedActivities = ref(false)
const openedVenues = ref(false)

watch(() => [props.active, props.section] as const, ([active, section]) => {
  if (!active) return
  if (section === 'ACTIVITY') openedActivities.value = true
  else openedVenues.value = true
}, { immediate: true })

function loadMore(): void {
  if (props.section === 'VENUE') void venueList.value?.loadMore()
  else void activityList.value?.loadMore()
}

defineExpose({ loadMore })
</script>

<template>
  <view class="activity-browse">
    <view v-if="ACTIVITY_PREVIEW_ENABLED && EXPERIENCE_PREVIEW_ENABLED" class="activity-browse__sections">
      <button class="activity-browse__section" :class="{ 'activity-browse__section--active': section === 'ACTIVITY' }"
        :aria-pressed="section === 'ACTIVITY'" data-testid="activity-section-enrollments" @click="emit('select', 'ACTIVITY')">
        活动报名
      </button>
      <button class="activity-browse__section" :class="{ 'activity-browse__section--active': section === 'VENUE' }"
        :aria-pressed="section === 'VENUE'" data-testid="activity-section-venues" @click="emit('select', 'VENUE')">
        场馆预约
      </button>
    </view>
    <view v-if="ACTIVITY_PREVIEW_ENABLED && openedActivities" v-show="section === 'ACTIVITY'">
      <ActivityChannel ref="activityList" :active="active && section === 'ACTIVITY'" :city-code="cityCode" />
    </view>
    <view v-if="EXPERIENCE_PREVIEW_ENABLED && openedVenues" v-show="section === 'VENUE'">
      <VenueChannel ref="venueList" :active="active && section === 'VENUE'" :city-code="cityCode" />
    </view>
  </view>
</template>

<style scoped>
.activity-browse__sections {
  display: flex;
  margin: 6px var(--app-page-horizontal-gutter) 0;
  padding: 3px;
  gap: 4px;
  border-radius: 12px;
  background: #e9edf3;
}
.activity-browse__section {
  flex: 1;
  min-height: 44px;
  margin: 0;
  padding: 0 8px;
  border-radius: 9px;
  color: #536178;
  background: transparent;
  font: inherit;
  font-size: 15px;
  line-height: 44px;
}
.activity-browse__section::after { border: 0; }
.activity-browse__section--active {
  color: #ab4207;
  font-weight: 700;
  background: #fff;
  box-shadow: 0 1px 4px rgb(37 53 78 / 10%);
}
</style>
