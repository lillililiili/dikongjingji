import type {
  InspectionCatalogSearchRequest,
} from '../../domain/inspection-catalog'
import type {
  InspectionCatalogRepository,
} from '../../domain/repositories/inspection-catalog-repository'

export class InspectionCatalogQuery {
  constructor(
    private readonly repository: InspectionCatalogRepository,
  ) {}

  portal(cityCode: string) {
    return this.repository.getPortal(requireCityCode(cityCode))
  }

  filters(cityCode: string) {
    return this.repository.getFilters(requireCityCode(cityCode))
  }

  services(request: InspectionCatalogSearchRequest) {
    return this.repository.search({
      ...request,
      cityCode: requireCityCode(request.cityCode),
    })
  }
}

function requireCityCode(cityCode: string): string {
  const normalized = cityCode.trim()
  if (!normalized) {
    throw new Error('cityCode is required')
  }
  return normalized
}
