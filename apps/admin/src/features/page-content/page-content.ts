import { http } from '@/core/http'

export interface Deliverable { code: string; title: string; imageUrl: string | null }

const imagePath = (id: string) => '/api/v1/ops/inspection/services/'+encodeURIComponent(id)+'/deliverable-images'
export const pageContent = {
  deliverables: (id: string) => http.get<Deliverable[]>(imagePath(id)),
  saveImage: (id: string, code: string, imageUrl: string, version: number) =>
    http.put<void>(imagePath(id)+'/'+encodeURIComponent(code), {imageUrl, version}),
}
