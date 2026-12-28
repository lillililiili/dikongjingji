import { ref } from 'vue'

import { platformCityApi } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { createRecentCityStorage } from '@/shared/city/data/recent-city-storage'
import { locateCurrentCityName } from '@/shared/city/data/uni-city-location'
import type { CityDirectory, PlatformCity } from '@/shared/city/domain/city-directory'
import { useCurrentCityStore, type CurrentCity } from '@/shared/city/state/current-city'
import type { CitySelectionSource } from '@/shared/city/presentation/CitySelectionSheet.vue'
import { openMpSetting } from '@/shared/platform/navigation'

/**
 * Local city picker for creator publish pages (video / knowledge).
 * Changing the target city here affects only the current submission draft and does not
 * unexpectedly overwrite the browsing city used on Home / Discover.
 */
export function usePublishCityPicker() {
  const currentCityStore = useCurrentCityStore()
  const recentStorage = createRecentCityStorage({
    get: (key) => uni.getStorageSync(key),
    set: (key, value) => uni.setStorageSync(key, value),
  })

  const initialCode =
    currentCityStore.currentCity?.code ?? import.meta.env.VITE_INSPECTION_DEFAULT_CITY_CODE?.trim() ?? ''
  const initialName =
    currentCityStore.currentCity?.name ?? import.meta.env.VITE_INSPECTION_DEFAULT_CITY_NAME?.trim() ?? ''

  const selectedCity = ref<CurrentCity | null>(
    initialCode ? { code: initialCode, name: initialName || initialCode } : null,
  )
  const isOpen = ref(false)
  const directory = ref<CityDirectory | null>(null)
  const isLoading = ref(false)
  const error = ref('')
  const isRelocating = ref(false)
  const locationDenied = ref(false)
  const recentCities = ref<PlatformCity[]>(loadRecent())

  function loadRecent(): PlatformCity[] {
    try {
      return recentStorage.load()
    } catch {
      return []
    }
  }

  async function loadDirectory(): Promise<void> {
    if (isLoading.value) return
    isLoading.value = true
    error.value = ''
    try {
      directory.value = await platformCityApi.load()
    } catch {
      error.value = '城市目录加载失败，请稍后重试'
    } finally {
      isLoading.value = false
    }
  }

  async function open(): Promise<void> {
    isOpen.value = true
    recentCities.value = loadRecent()
    if (!directory.value) await loadDirectory()
  }

  function close(): void {
    isOpen.value = false
  }

  function select(payload: { city: PlatformCity; source: CitySelectionSource }): void {
    locationDenied.value = false
    selectedCity.value = {
      code: payload.city.code,
      name: payload.city.name,
      provinceCode: payload.city.provinceCode,
    }
    try {
      recentStorage.save(payload.city)
      recentCities.value = loadRecent()
    } catch {
      // Optional cache.
    }
    if (payload.source === 'SEARCH') {
      void platformCityApi.recordSearchSelection(payload.city.code).catch(() => undefined)
    }
    isOpen.value = false
  }

  async function relocate(): Promise<void> {
    if (isRelocating.value) return
    const request = currentCityStore.beginLocation()
    isRelocating.value = true
    try {
      const locatedName = await locateCurrentCityName()
      locationDenied.value = false
      currentCityStore.finishLocation(request, locatedName)
    } catch (err) {
      if (currentCityStore.finishLocation(request, null)) {
        if (err instanceof Error && err.message === 'CITY_LOCATION_PERMISSION_DENIED') {
          locationDenied.value = true
          uni.showToast({ title: '未开启定位权限，可手动选城市或去设置开启', icon: 'none' })
        } else {
          uni.showToast({ title: '定位失败，请手动选择城市', icon: 'none' })
        }
      }
    } finally {
      isRelocating.value = false
    }
  }

  function openLocationSetting(): void {
    openMpSetting()
  }

  return {
    selectedCity,
    locatedCityName: () => currentCityStore.locatedCityName,
    isOpen,
    directory,
    isLoading,
    error,
    isRelocating,
    locationDenied,
    recentCities,
    open,
    close,
    select,
    loadDirectory,
    relocate,
    openLocationSetting,
  }
}
