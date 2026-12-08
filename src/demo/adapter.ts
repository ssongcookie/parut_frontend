import {
  AxiosError,
  AxiosHeaders,
  getAdapter,
  type AxiosAdapter,
  type AxiosRequestConfig,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import { DEMO_BASE_URL, DEMO_UPLOAD_ORIGIN } from './config'
import { advanceTime } from './domain'
import { accountRoutes } from './handlers/account'
import { catalogRoutes } from './handlers/catalog'
import { orderRoutes } from './handlers/orders'
import { DemoError, type Auth, type Ctx } from './http'
import { matchRoute } from './router'
import { getState, replaceState, saveState } from './store'
import { parseToken } from './token'
import type { DemoRole, DemoState } from './types'
import { storeUpload } from './uploads'

const routes = [...accountRoutes, ...catalogRoutes, ...orderRoutes]
const ROLES: DemoRole[] = ['CUSTOMER', 'SELLER', 'ADMIN', 'PENDING_SELLER']

const delay = () => new Promise((resolve) => setTimeout(resolve, 150 + Math.random() * 250))

function readHeaders(config: InternalAxiosRequestConfig) {
  const headers: Record<string, string> = {}
  const raw = AxiosHeaders.from(config.headers as AxiosHeaders).toJSON()
  for (const [key, value] of Object.entries(raw)) {
    if (value !== undefined && value !== null) headers[key.toLowerCase()] = String(value)
  }
  return headers
}

function readQuery(url: URL, params: unknown) {
  const query: Record<string, string> = {}
  url.searchParams.forEach((value, key) => (query[key] = value))
  if (params && typeof params === 'object') {
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      if (value === undefined || value === null || value === '') continue
      query[key] = Array.isArray(value) ? value.join(',') : String(value)
    }
  }
  return query
}

function readBody(data: unknown): Record<string, unknown> {
  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data) as unknown
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  if (data && typeof data === 'object' && !(data instanceof Blob) && !(data instanceof FormData)) {
    return data as Record<string, unknown>
  }
  return {}
}

function respond<T>(config: InternalAxiosRequestConfig, status: number, data: T): AxiosResponse<T> {
  return {
    data,
    status,
    statusText: status < 400 ? 'OK' : 'Error',
    headers: { 'content-type': 'application/json' },
    config,
    request: { responseURL: config.url },
  }
}

function reject(config: InternalAxiosRequestConfig, status: number, code: string, message: string): never {
  const body = { success: false, code, message, traceId: 'demo', timestamp: new Date().toISOString() }
  const response = respond(config, status, body)
  throw new AxiosError(
    message,
    status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
    config,
    response.request,
    response,
  )
}

function resolveAuth(config: InternalAxiosRequestConfig, headers: Record<string, string>, path: string, now: number): Auth | null {
  const payload = parseToken(headers.authorization)
  if (!payload || payload.typ !== 'access' || !ROLES.includes(payload.role)) return null
  // 만료된 액세스 토큰은 401로 돌려 api.ts 인터셉터가 재발급하게 한다.
  if (payload.exp * 1000 <= now && !path.startsWith('/api/v1/auth/')) {
    reject(config, 401, 'INVALID_TOKEN', '유효하지 않거나 만료된 토큰입니다.')
  }
  return { userId: payload.sub, role: payload.role }
}

/** apiClient 전용 어댑터. 네트워크 대신 브라우저 안의 데모 저장소가 백엔드 규칙대로 응답한다. */
export const demoAdapter: AxiosAdapter = async (config) => {
  await delay()
  const url = new URL(config.url ?? '/', config.baseURL || DEMO_BASE_URL)
  const method = (config.method ?? 'get').toUpperCase()
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const headers = readHeaders(config)
  const now = Date.now()
  const auth = resolveAuth(config, headers, path, now)

  const state = getState()
  advanceTime(state, now)
  const matched = matchRoute(routes, method, path)
  if (!matched) {
    saveState()
    return reject(config, 404, 'NOT_FOUND', `데모 모드에서 지원하지 않는 API입니다. (${method} ${path})`)
  }

  const ctx: Ctx = {
    method,
    path,
    params: matched.params,
    query: readQuery(url, config.params),
    body: readBody(config.data),
    headers,
    auth,
    now,
  }
  const snapshot = JSON.stringify(state)
  try {
    const data = await matched.route.handler(ctx, state)
    saveState()
    const envelope = {
      code: 'OK',
      data: data === undefined ? null : (JSON.parse(JSON.stringify(data)) as unknown),
      traceId: 'demo',
      timestamp: new Date().toISOString(),
    }
    return respond(config, method === 'POST' ? 201 : 200, envelope)
  } catch (error) {
    replaceState(JSON.parse(snapshot) as DemoState)
    saveState()
    if (error instanceof DemoError) return reject(config, error.status, error.code, error.message)
    console.error('[demo] handler failed', error)
    return reject(config, 500, 'INTERNAL_SERVER_ERROR', '데모 서버 내부 오류가 발생했습니다.')
  }
}

/**
 * 전역 axios용 어댑터. 상품 이미지 업로드는 presigned URL로 전역 axios.put을 보내므로
 * 데모 업로드 주소로 가는 PUT만 가로채 파일을 메모리에 보관하고, 나머지는 원래 어댑터로 보낸다.
 */
export function createUploadAdapter(original: AxiosRequestConfig['adapter']): AxiosAdapter {
  let fallback: AxiosAdapter | null = null
  return async (config) => {
    const target = config.url ?? ''
    if (target.startsWith(DEMO_UPLOAD_ORIGIN) && (config.method ?? '').toLowerCase() === 'put') {
      await delay()
      const imageKey = target.slice(DEMO_UPLOAD_ORIGIN.length + 1)
      if (config.data instanceof Blob) storeUpload(imageKey, config.data)
      else return reject(config, 400, 'IMAGE_UPLOAD_NOT_FOUND', '업로드할 파일이 없습니다.')
      return respond(config, 200, '')
    }
    fallback ??= getAdapter(original)
    return fallback(config)
  }
}
