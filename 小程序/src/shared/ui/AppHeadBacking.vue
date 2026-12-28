<script setup lang="ts">
// For pages that start with a picture or a profile block and keep a floating back button on
// screen instead of the usual head. When the rest of the page scrolls up to that button, this
// puts a plain strip behind it, so the content does not slide under the status bar.
//
// How it works, without listening to scroll: the strip is fixed to the top of the screen all
// along, but it is only painted inside `.head-backing`, a see-through box laid over the part of
// the page that comes after the top block. While that part is still below the strip nothing
// shows; whatever of it has scrolled up behind the strip is covered.
//
// Put it inside a positioned container that reaches the bottom of the page. `top` is where the
// box starts inside that container; the default suits a container that starts at the screen top.
// The page's floating buttons need `position: fixed` and a z-index above 1 to stay on the strip.
import { mpHeadBackingStripStyle } from './mp-nav-metrics'

withDefaults(defineProps<{ top?: string }>(), { top: 'calc(var(--status-bar-height) + 52px)' })

const stripStyle = mpHeadBackingStripStyle()
</script>

<template>
  <view class="head-backing" :style="{ top }">
    <view class="head-backing__strip" :style="stripStyle" />
  </view>
</template>

<style scoped>
.head-backing {
  position: absolute;
  z-index: 1;
  right: 0;
  bottom: 0;
  left: 0;
  /* Clips the fixed strip below to this box. */
  clip-path: inset(0);
  pointer-events: none;
}

.head-backing__strip {
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  height: calc(var(--status-bar-height) + 52px);
  /* The same soft gradient as AppPageHeader. */
  background: linear-gradient(125deg, #fff9f3, #f3f7ff 65%, #edf9f4);
}
</style>
