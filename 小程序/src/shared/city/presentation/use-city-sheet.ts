import { getCurrentScope, onScopeDispose, ref } from 'vue'

import { openMpSetting } from '@/shared/platform/navigation'
import { createRecentCityStorage } from '../data/recent-city-storage'
import { locateCurrentCityName } from '../data/uni-city-location'
import type { CityDirectory, PlatformCity } from '../domain/city-directory'
import { useCurrentCityStore } from '../state/current-city'
import type { CitySelectionSource } from './CitySelectionSheet.vue'

export interface CitySheetApi {
  load(): Promise<CityDirectory>
  recordSearchSelection(cityCode: string): Promise<unknown>
}

export function useCitySheet(api: CitySheetApi, onCitySelected: () => void) {
  const currentCityStore = useCurrentCityStore()
  const recentCityStorage = createRecentCityStorage({
    get: (key) => uni.getStorageSync(key),
    set: (key, value) => uni.setStorageSync(key, value),
  })
  const isOpen = ref(false)
  const directory = ref<CityDirectory | null>(null)
  const isLoading = ref(false)
  const error = ref('')
  const recentCities = ref<PlatformCity[]>(loadRecentCities())
  const isRelocating = ref(false)
  const locationDenied = ref(false)
  let pendingLocation: number | null = null
  if (getCurrentScope()) onScopeDispose(cancelRelocation)

  function loadRecentCities(): PlatformCity[] {
    try {
      return recentCityStorage.load()
    } catch {
      return []
    }
  }

  function showToast(title: string): void {
    uni.showToast({ title, icon: 'none' })
  }

  function cancelRelocation(): void {
    if (pendingLocation !== null) currentCityStore.cancelLocation(pendingLocation)
    pendingLocation = null
    isRelocating.value = false
  }

  function applyCity(city: PlatformCity, source: CitySelectionSource): void {
    currentCityStore.setCurrentCity({
      code: city.code,
      name: city.name,
      provinceCode: city.provinceCode,
    })

    try {
      recentCityStorage.save(city)
      recentCities.value = loadRecentCities()
    } catch {
      showToast('最近城市保存失败')
    }

    isOpen.value = false
    if (source === 'SEARCH') {
      void api.recordSearchSelection(city.code).catch(() => undefined)
    }
    onCitySelected()
  }

  async function loadDirectory(): Promise<void> {
    if (isLoading.value) return

    isLoading.value = true
    error.value = ''
    try {
      directory.value = await api.load()
    } catch {
      error.value = '城市目录加载失败，请稍后重试'
    } finally {
      isLoading.value = false
    }
  }

  async function open(): Promise<void> {
    isOpen.value = true
    recentCities.value = loadRecentCities()
    if (!directory.value) await loadDirectory()
  }

  function close(): void {
    cancelRelocation()
    isOpen.value = false
  }

  function select(payload: {
    city: PlatformCity
    source: CitySelectionSource
  }): void {
    locationDenied.value = false
    cancelRelocation()
    applyCity(payload.city, payload.source)
  }

  async function relocate(): Promise<void> {
    if (isRelocating.value) return

    const request = currentCityStore.beginLocation()
    pendingLocation = request
    isRelocating.value = true
    try {
      const locatedName = await locateCurrentCityName()
      locationDenied.value = false
      currentCityStore.finishLocation(request, locatedName)
    } catch (err) {
      if (currentCityStore.finishLocation(request, null)) {
        if (err instanceof Error && err.message === 'CITY_LOCATION_PERMISSION_DENIED') {
          locationDenied.value = true
          showToast('未开启定位权限，可手动选城市或去设置开启')
        } else {
          showToast('定位失败，请手动选择城市')
        }
      }
    } finally {
      if (pendingLocation === request) {
        pendingLocation = null
        isRelocating.value = false
      }
    }
  }

  async function openLocationSetting(): Promise<void> {
    const opened = await openMpSetting()
    if (opened) {
      locationDenied.value = false
      await relocate()
    }
  }

  return {
    isOpen,
    directory,
    isLoading,
    error,
    recentCities,
    isRelocating,
    locationDenied,
    open,
    close,
    select,
    relocate,
    openLocationSetting,
    loadDirectory,
  }
}
