<script setup lang="ts">
import { formatCourseAmount } from '@/features/course/application/course-format'
import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import { buildCourseDetailUrl } from '@/features/course/navigation/course-routes'
import LineIcon from '@/shared/ui/LineIcon.vue'
import type { MallGiftCourse } from '../../domain/mall'

defineProps<{ courses: readonly MallGiftCourse[] }>()

function openCourse(courseId: string): void {
  uni.navigateTo({ url: buildCourseDetailUrl(courseId) })
}
</script>

<template>
  <view v-if="COURSE_PREVIEW_ENABLED" class="offer-gifts" data-testid="mall-offer-gifts">
    <view class="offer-gifts__head">
      <text class="offer-gifts__badge">购买赠送</text>
      <text>确认收货或完成自提后，在「我的课程」查看</text>
    </view>
    <button v-for="course in courses" :key="course.courseId" class="offer-gifts__course"
            :data-testid="`mall-offer-gift-${course.courseId}`" @click="openCourse(course.courseId)">
      <view class="offer-gifts__copy">
        <text class="offer-gifts__title">{{ course.title }}</text>
        <text class="offer-gifts__meta">录播课{{ course.validityDays ? ' · 有效期 ' + course.validityDays + ' 天' : '' }}</text>
      </view>
      <text v-if="course.priceAmountMinor != null" class="offer-gifts__price">
        单独售价 {{ formatCourseAmount(course.priceAmountMinor) }}
      </text>
      <LineIcon name="forward" :size="14" color="#a8785b" :stroke-width="2" />
    </button>
  </view>
</template>

<style scoped>
.offer-gifts {
  margin: 10px 0;
  padding: 10px 10px 4px;
  border-radius: 10px;
  background: #fff6ec;
}
.offer-gifts__head,
.offer-gifts__course {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  line-height: 1.5;
  color: #865030;
}
.offer-gifts__badge {
  flex: none;
  padding: 1px 5px;
  border-radius: 4px;
  background: #ffe4ca;
  color: #a03e00;
  font-weight: 600;
}
.offer-gifts__course {
  width: 100%;
  min-height: 48px;
  margin: 0;
  padding: 7px 0;
  border: 0;
  background: transparent;
  text-align: left;
}
.offer-gifts__course::after { border: 0; }
.offer-gifts__course + .offer-gifts__course { border-top: 1px solid #f5e3d2; }
.offer-gifts__copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.offer-gifts__title { color: #21304a; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.offer-gifts__meta { color: #775c4b; }
.offer-gifts__price { flex: none; font-size: 12px; }
</style>
