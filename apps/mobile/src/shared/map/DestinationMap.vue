<script>
import destinationMap from './destination-map-options'
export default destinationMap
</script>

<template>
  <view class="destination-map" :map-input="mapInput" :change:map-input="destinationMapRenderer.draw" />
</template>

<!-- Render in the real Android WebView/H5 DOM, outside the native AMap GL surface. -->
<script module="destinationMapRenderer" lang="renderjs">
import renderer from './map-frame-renderer'
export default renderer
</script>
<style scoped>
.destination-map { width: 100%; height: 100%; }
.destination-map :deep(.destination-raster), .destination-map :deep(.destination-raster__layer) { position: absolute; inset: 0; overflow: hidden; }
.destination-map :deep(.destination-raster__layer) { cursor: grab; touch-action: none; user-select: none; }
.destination-map :deep(.destination-raster__layer:active) { cursor: grabbing; }
.destination-map :deep(.destination-raster__image) { display: block; width: 100%; height: 100%; pointer-events: none; }
.destination-map :deep(.destination-raster__pin) { position: absolute; visibility: hidden; box-sizing: border-box; width: 22px; height: 22px; border: 2px solid #fff; border-radius: 50% 50% 50% 0; background: #1768af; box-shadow: 0 2px 4px #1c416455; transform-origin: 0 100%; transform: translateY(-100%) rotate(-45deg); pointer-events: none; }
.destination-map :deep(.destination-raster__pin::after) { content: ''; position: absolute; inset: 5px; border-radius: 50%; background: #fff; }
.destination-map :deep(.destination-raster__zoom) { position: absolute; top: 12px; right: 12px; border-radius: 8px; background: #fff; box-shadow: 0 1px 5px #2343; overflow: hidden; }
.destination-map :deep(.destination-raster__zoom-button) { display: block; width: 42px; height: 42px; border: 0; background: #fff; color: #243853; font-size: 23px; cursor: pointer; }
.destination-map :deep(.destination-raster__zoom-button + .destination-raster__zoom-button) { border-top: 1px solid #e2e7eb; }
.destination-map :deep(.destination-raster__zoom-button:disabled) { color: #9ba6b3; }
</style>
