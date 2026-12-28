import { activityApi } from '../../activity/data/activity-api-client'
import { experienceApi } from '../../experience/data/experience-api-client'
import { inspectionServiceDetailApi } from '../../inspection/data/service-flow/uni-booking-http-client'
import { mallApi } from '../../mall/data/mall-api-client'
import { proServiceApi } from '../../proservice/data/proservice-api-client'

import type { ContentLinkedApis } from '../application/content-refs'

// Article mentions reuse each linked module's public client.
export const contentLinkedApis: ContentLinkedApis = {
  inspection: inspectionServiceDetailApi,
  proService: proServiceApi,
  mall: mallApi,
  activity: activityApi,
  experience: experienceApi,
}
