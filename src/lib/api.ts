import axios from 'axios'
import type { AxiosError, InternalAxiosRequestConfig } from 'axios'
import { createUploadAdapter, demoAdapter } from '../demo/adapter'
import { DEMO_BASE_URL, isDemo } from '../demo/config'

const ACCESS_TOKEN_KEY = 'parut.accessToken'
const REFRESH_TOKEN_KEY = 'parut.refreshToken'
// 데모 모드(VITE_DEMO !== 'false')에서는 백엔드 없이 브라우저 안의 목 API가 응답한다.
const API_BASE_URL = isDemo
  ? DEMO_BASE_URL
  : import.meta.env.DEV
    ? 'http://localhost:8080'
    : import.meta.env.VITE_API_BASE_URL

if (!API_BASE_URL) {
  throw new Error('VITE_API_BASE_URL이 설정되지 않았습니다.')
}

export const authStorage = {
  getAccessToken: () => localStorage.getItem(ACCESS_TOKEN_KEY),
  getRefreshToken: () => localStorage.getItem(REFRESH_TOKEN_KEY),
  getRole: () => {
    const token = localStorage.getItem(ACCESS_TOKEN_KEY)
    if (!token) return null
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      return typeof payload.role === 'string' ? payload.role : null
    } catch {
      return null
    }
  },
  setTokens: (accessToken: string, refreshToken: string) => {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken)
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken)
  },
  clear: () => {
    localStorage.removeItem(ACCESS_TOKEN_KEY)
    localStorage.removeItem(REFRESH_TOKEN_KEY)
  },
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
})

if (isDemo) {
  apiClient.defaults.adapter = demoAdapter
  // 이미지 업로드의 presigned URL PUT은 전역 axios로 나가므로 데모 업로드 주소만 가로챈다.
  axios.defaults.adapter = createUploadAdapter(axios.defaults.adapter)
}

let refreshPromise: Promise<string | null> | null = null

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = authStorage.getAccessToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as
      (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined
    const refreshToken = authStorage.getRefreshToken()

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      !refreshToken ||
      originalRequest.url?.includes('/auth/reissue')
    ) {
      return Promise.reject(error)
    }

    originalRequest._retry = true
    refreshPromise ??= apiClient
      .post<ApiResponse<TokenResponse>>('/api/v1/auth/reissue', null, {
        headers: { 'Refresh-Token': refreshToken },
      })
      .then(({ data }) => {
        authStorage.setTokens(data.data.accessToken, data.data.refreshToken)
        return data.data.accessToken
      })
      .catch(() => {
        authStorage.clear()
        return null
      })
      .finally(() => {
        refreshPromise = null
      })

    const newAccessToken = await refreshPromise
    if (!newAccessToken) return Promise.reject(error)
    originalRequest.headers.Authorization = `Bearer ${newAccessToken}`
    return apiClient(originalRequest)
  },
)

export type ApiResponse<T> = {
  code: string
  data: T
  traceId?: string
  timestamp?: string
}

export type TokenResponse = {
  accessToken: string
  refreshToken: string
}
