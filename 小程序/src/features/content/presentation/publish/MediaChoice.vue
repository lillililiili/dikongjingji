<script setup lang="ts">
import LineIcon from '@/shared/ui/LineIcon.vue'

defineProps<{
  kind: 'video' | 'cover' | 'extra'
  testId: string
  label: string
  hint: string
  selected?: string
  disabled: boolean
}>()
defineEmits<{ pick: [] }>()
</script>

<template>
  <button
    role="button"
    :class="['choice', { 'choice--extra': kind === 'extra', 'choice--selected': selected }]"
    :data-testid="testId"
    :aria-label="selected || label + '，' + hint"
    :disabled="disabled"
    @click="$emit('pick')"
  >
    <template v-if="selected">
      <slot />
      <text class="choice__action">{{ selected }}</text>
    </template>
    <template v-else>
      <view class="choice__illustration">
        <LineIcon v-if="kind === 'extra'" :size="32" :stroke-width="1.55" color="#848791"
                  d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M4 16l5-5 4 4 3-3 4 4M18 2v6m-3-3h6" />
        <image v-else class="choice__art" mode="aspectFit" aria-hidden="true"
               :src="kind === 'video' ? '/static/images/creator/add-video.svg' : '/static/images/creator/add-cover.svg'" lazy-load />
      </view>
      <text class="choice__label">{{ label }}</text>
      <text class="choice__hint">{{ hint }}</text>
    </template>
  </button>
</template>

<style scoped>
.choice {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex: 1.65;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  min-height: clamp(140px, 40vw, 176px);
  padding: 12px 5px;
  margin: 0;
  border-radius: 15px;
  background: #fff4ea;
  color: #25262a;
  line-height: 1.4;
  overflow: hidden;
}
.choice::after { border: 0; }
.choice:active { opacity: .83; }
.choice--extra { flex: 1; background: #f5f6f8; }
.choice--selected { background: #2c2c2c; }
.choice__illustration { height: 46px; display: flex; align-items: center; justify-content: center; }
.choice__art { width: 53px; height: 46px; }
.choice__label { font-size: 15px; font-weight: 600; color: #2a2724; }
.choice__hint { font-size: 12px; color: #736962; line-height: 18px; white-space: pre-line; }
.choice--extra .choice__hint { color: #696d76; }
.choice__action {
  position: absolute;
  padding: 4px 9px;
  bottom: 8px;
  border-radius: 15px;
  font-size: 12px;
  color: white;
  background: rgba(15, 16, 20, .62);
}
@media (max-height: 700px) {
  .choice { min-height: 124px; gap: 2px; padding: 8px 4px; }
}
</style>
