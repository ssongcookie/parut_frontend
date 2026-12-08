import { useQuery } from '@tanstack/react-query'
import { apiClient, type ApiResponse } from '../../lib/api'
import type { Delivery } from '../delivery/api'
import type { Refund } from '../refunds/api'

// 백엔드 order-service의 관리자 조회 API(오프셋 페이지)
// GET /api/v1/admin/deliveries, GET /api/v1/admin/refunds

export type OffsetPage<T> = {
  content: T[]
  pageInfo: {
    page: number
    size: number
    totalElements: number
    totalPages: number
    last: boolean
  }
}

export type AdminDelivery = Delivery & {
  orderId: string
  customerId: string
  sellerId: string
}

export type AdminRefund = Refund & {
  customerId: string
  sellerId: string
}

export async function getAdminDeliveries(params: { status?: Delivery['status']; page?: number; size?: number } = {}) {
  const response = await apiClient.get<ApiResponse<OffsetPage<AdminDelivery>>>('/api/v1/admin/deliveries', {
    params: { page: params.page ?? 0, size: params.size ?? 20, status: params.status },
  })
  return response.data.data
}

export async function getAdminRefunds(params: { status?: Refund['status']; page?: number; size?: number } = {}) {
  const response = await apiClient.get<ApiResponse<OffsetPage<AdminRefund>>>('/api/v1/admin/refunds', {
    params: { page: params.page ?? 0, size: params.size ?? 20, status: params.status },
  })
  return response.data.data
}

export function useAdminDeliveries(params: { status?: Delivery['status']; page?: number; size?: number } = {}, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'deliveries', params],
    queryFn: () => getAdminDeliveries(params),
    enabled,
  })
}

export function useAdminRefunds(params: { status?: Refund['status']; page?: number; size?: number } = {}, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'refunds', params],
    queryFn: () => getAdminRefunds(params),
    enabled,
  })
}
