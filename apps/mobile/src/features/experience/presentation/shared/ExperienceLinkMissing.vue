<script setup lang="ts">
import { openHomeChannel, openHomeVenues } from '@/app-shell/navigation/home-entry'

const props = defineProps<{ venueCityCode?: string }>()

function openEntry(): void {
  if (props.venueCityCode !== undefined) openHomeVenues(props.venueCityCode)
  else openHomeChannel('RECOMMEND')
}
</script>

<template>
  <view class="missing" data-testid="experience-link-missing">
    <text>链接缺少必要信息，请重新选择{{ venueCityCode !== undefined ? '场馆' : '内容' }}</text>
    <button class="missing__action" role="button" @click="openEntry">{{ venueCityCode !== undefined ? '查看场馆' : '返回首页' }}</button>
  </view>
</template>

<style scoped>
.missing {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 64px 20px;
  color: #526275;
  font-size: 15px;
  text-align: center;
}
.missing__action {
  min-height: 44px;
  margin: 0;
  padding: 0 20px;
  border-radius: 22px;
  background: #ff6900;
  color: #fff;
  font-size: 15px;
  line-height: 44px;
}
</style>
