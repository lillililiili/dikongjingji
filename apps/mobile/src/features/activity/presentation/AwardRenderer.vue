<script lang="ts">
import { defineComponent, type PropType } from 'vue'
import type { RenderInput, RenderOutput } from '../award-renderer'
export default defineComponent({
  props: { frame: { type: Object as PropType<RenderInput | null>, default: null } },
  emits: ['result'],
  methods: {
    receiveArtwork(result: RenderOutput) { this.$emit('result', result) },
  },
})
</script>
<template>
  <view aria-hidden="true" class="award-renderer" :frame="frame" :change:frame="awardFrame.draw" />
</template>
<script module="awardFrame" lang="renderjs">
import renderer from '../award-renderer'
export default renderer
</script>
<style scoped>
.award-renderer { position: absolute; width: 0; height: 0; overflow: hidden; pointer-events: none; }
</style>
