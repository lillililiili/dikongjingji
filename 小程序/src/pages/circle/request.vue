<script setup lang="ts">
import { computed, ref } from 'vue'
import { preview, authorFor, hint } from '@/features/circle/preview'
import { useCirclePage } from '@/features/circle/use-circle-page'
const id = useCirclePage()
const pilot = computed(() => authorFor(id.value))
const task = ref('')
const place = ref('')
const time = ref('')
const now = new Date()
const today = [now.getFullYear(), String(now.getMonth()+1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
function dateChange(event: { detail: { value: string } }) { time.value = event.detail.value }
const people = ref(1)
const budget = ref('')
const options = ['原始照片', '视频素材', '剪辑成片', '正射影像', '三维模型', '作业报告', '其他']
const outputs = ref<string[]>([])
function toggleOutput(label: string) {
  outputs.value = outputs.value.includes(label) ? outputs.value.filter(item => item !== label) : [...outputs.value, label]
}
function submit() { hint('作业邀请暂无接口') }
</script>
<template>
  <view v-if="preview" class="fc">
    <view class="fc-preview">仅预览邀请流程，不会通知飞手或创建订单</view>
    <template v-if="pilot && pilot.pilot">
      <view class="fc-panel fc-person">
        <view class="fc-avatar">{{ pilot.name.slice(0, 1) }}</view>
        <view><view class="fc-name">{{ pilot.name }} · 主飞手</view><view class="fc-note">{{ pilot.skills.join(' · ') }}</view></view>
      </view>
      <view class="fc-panel">
        <view class="fc-row">
          <text class="fc-name">作业人数</text>
          <view class="fc-row">
            <button class="fc-btn fc-outline" :disabled="people <= 1" @tap="people--">−</button>
            <text>{{ people }} 人</text>
            <button class="fc-btn fc-outline" :disabled="people >= 50" @tap="people++">＋</button>
          </view>
        </view>
        <view class="fc-note">指定 1 名主飞手{{ people > 1 ? '，其余 ' + (people - 1) + ' 人由服务商安排' : '' }}</view>
        <view class="fc-name">作业日期</view>
        <picker mode="date" :start="today" :value="time || today" @change="dateChange"><view class="fc-input">{{ time || '选择日期' }}</view></picker>
        <view class="fc-name">作业地点</view>
        <input v-model="place" class="fc-input" placeholder="城市、区县或场地名称" :maxlength="54" />
        <view class="fc-name">作业需求</view>
        <textarea v-model="task" class="fc-area" placeholder="说明作业类型、时间段、设备与交付要求" :maxlength="300" />
        <view class="fc-name">预算上限（元）</view>
        <input class="fc-input" v-model="budget" type="digit" :maxlength="12" placeholder="选填，可协商" />
        <view class="fc-name">交付成果（可多选）</view>
        <view class="fc-actions">
          <button v-for="option in options" :key="option" class="fc-btn" :aria-pressed="outputs.includes(option)"
            :class="outputs.includes(option) ? 'fc-primary' : 'fc-outline'" @tap="toggleOutput(option)">{{ option }}</button>
        </view>
        <button class="fc-btn fc-primary fc-wide" @tap="submit">提交邀请</button>
      </view>
    </template>
    <view v-else class="fc-empty">请从可邀请的飞手名片进入</view>
  </view>
</template>
<style scoped>
@import '@/features/circle/circle.css';
</style>
