import type { CascaderOption } from 'element-plus'
import { computed, onMounted, ref, shallowRef } from 'vue'

import { http } from '@/core/http'

export interface CityNode {
  code: string
  name: string
  provinceName: string
}

export interface ProvinceNode {
  code: string
  name: string
  cities: Array<{ code: string, name: string, serviceStatus?: 'OPEN' | 'PREPARING' | 'CLOSED' }>
}

interface CityDirectoryResponse {
  provinces: ProvinceNode[]
}

const provinces = shallowRef<ProvinceNode[]>([])
const status = ref<'loading' | 'ready' | 'empty' | 'error'>('loading')
let pendingLoad: Promise<void> | null = null

async function loadDirectory(): Promise<void> {
  status.value = 'loading'
  try {
    const directory = await http.get<CityDirectoryResponse>('/api/v1/platform/cities')
    if (!Array.isArray(directory?.provinces) || !directory.provinces.every(province =>
      typeof province?.code === 'string' && typeof province.name === 'string' &&
      Array.isArray(province.cities) && province.cities.every(city =>
        typeof city?.code === 'string' && typeof city.name === 'string'))) {
      throw new Error('城市目录格式异常')
    }
    provinces.value = directory.provinces
    status.value = provinces.value.some(province => province.cities.length > 0) ? 'ready' : 'empty'
  } catch {
    provinces.value = []
    status.value = 'error'
  }
}

function ensureCitiesLoaded(): Promise<void> {
  if (status.value === 'ready') return Promise.resolve()
  if (!pendingLoad) {
    pendingLoad = loadDirectory().finally(() => { pendingLoad = null })
  }
  return pendingLoad
}

export function useCityNames() {
  onMounted(() => {
    void ensureCitiesLoaded()
  })

  const cities = computed<CityNode[]>(() =>
    provinces.value.flatMap((province) =>
      province.cities.map((city) => ({
        code: city.code,
        name: city.name,
        provinceName: province.name,
      })),
    ),
  )

  const nameMap = computed<Record<string, string>>(() => {
    const map: Record<string, string> = {}
    for (const city of cities.value) {
      map[city.code] = city.name
    }
    return map
  })

  const cascaderOptions = computed<CascaderOption[]>(() =>
    provinces.value
      .filter((province) => province.cities.length > 0)
      .map((province) => ({
        value: `province:${province.code}`,
        label: province.name,
        children: province.cities.map((city) => ({
          value: city.code,
          label: city.name,
        })),
      })),
  )

  function buildCascaderOptions(
    selectedCodes: readonly string[],
    knownNames?: Readonly<Record<string, string | null>>,
  ): CascaderOption[] {
    const existingCodes = new Set(cities.value.map((city) => city.code))
    const missing = selectedCodes
      .filter((code) => Boolean(code) && !existingCodes.has(code))
      .map((code) => ({
        value: code,
        label: knownNames?.[code] ?? code,
      }))
    if (missing.length === 0) return cascaderOptions.value
    return [
      {
        value: 'province:_selected',
        label: '已选城市',
        children: missing,
      },
      ...cascaderOptions.value,
    ]
  }

  function cityName(cityCode: string | null | undefined, emptyLabel = '全国'): string {
    if (!cityCode) return emptyLabel
    return nameMap.value[cityCode] ?? cityCode
  }

  function closedCityStatus(code: string) {
    for (const province of provinces.value) {
      const service = province.cities.find(city => city.code === code)?.serviceStatus
      if (service) return service === 'OPEN' ? undefined : service
    }
  }

  return {
    status,
    buildCascaderOptions,
    cityName,
    closedCityStatus,
    ensureCitiesLoaded,
  }
}
