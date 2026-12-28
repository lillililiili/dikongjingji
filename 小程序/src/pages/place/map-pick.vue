<script setup lang="ts">
import { onLoad, onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { gcj02ToWgs84 } from '@/features/place/application/map-projection'
import { mapPlaceProvider } from '@/features/place/data/map-place-provider-client'
import type { PickedPlace } from '@/features/place/domain/map-place'
import { leavePlacePage, parseMapPickTarget, type MapPickTarget } from '@/features/place/navigation/place-routes'
import MapPickPage from '@/features/place/presentation/MapPickPage.vue'
import PlaceUnavailable from '@/features/place/presentation/PlaceUnavailable.vue'
import { useMapPickResultStore } from '@/features/place/state/map-pick-result'
import { PLACE_PREVIEW_ENABLED } from '@/features/place/application/place-preview'
import { chooseMpLocation } from '@/shared/platform/location'

const results = useMapPickResultStore()
const target = ref<MapPickTarget | null>(null)
const loaded = ref(false)
const useFallbackPicker = ref(true)
const pickerRef = ref<InstanceType<typeof MapPickPage> | null>(null)

function launchNativeMpPicker(): void {
  useFallbackPicker.value = false
  void chooseMpLocation().then(
    (chosen) => {
      if (!chosen) {
        leavePlacePage()
        return
      }
      const wgs = gcj02ToWgs84({ latitude: chosen.latitude, longitude: chosen.longitude })
      confirm({
        name: chosen.name || chosen.address,
        address: chosen.address || chosen.name,
        point: { latitude: wgs.latitude, longitude: wgs.longitude },
      })
    },
    () => {
      useFallbackPicker.value = true
    },
  )
}

onLoad((query) => {
  target.value = parseMapPickTarget(query)
  loaded.value = true
  // #ifdef MP-WEIXIN
  if (PLACE_PREVIEW_ENABLED && target.value) {
    launchNativeMpPicker()
  }
  // #endif
})

onShow(() => {
  pickerRef.value?.handlePageShow()
})

// The opening form takes the place when it is shown again (board MapPick: 确认地址 → back).
function confirm(place: PickedPlace): void {
  if (target.value) results.put(target.value.requestId, place)
  leavePlacePage()
}
</script>

<template>
  <MapPickPage
    v-if="PLACE_PREVIEW_ENABLED && loaded && target && useFallbackPicker"
    ref="pickerRef"
    :provider="mapPlaceProvider"
    :purpose="target.purpose"
    :city="{ code: target.cityCode, name: target.cityName }"
    @back="leavePlacePage"
    @confirm="confirm"
  />
  <PlaceUnavailable v-else-if="loaded && !target" message="地图选点暂不可用，可在表单中手动填写地址" data-testid="map-pick-missing" />
</template>
