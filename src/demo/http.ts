import type { DemoRole } from './types'

/** 백엔드 ErrorResponse(code, message)와 같은 모양으로 내려줄 오류 */
export class DemoError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const fail = (status: number, code: string, message: string): never => {
  throw new DemoError(status, code, message)
}

export const badRequest = (message = '입력값이 올바르지 않습니다.', code = 'INVALID_INPUT_VALUE') =>
  fail(400, code, message)
export const notFound = (code: string, message: string) => fail(404, code, message)
export const conflict = (code: string, message: string) => fail(409, code, message)
export const forbidden = (message = '접근 권한이 없습니다.', code = 'FORBIDDEN') => fail(403, code, message)

export type Auth = { userId: string; role: DemoRole }

export type Ctx = {
  method: string
  path: string
  params: Record<string, string>
  query: Record<string, string>
  body: Record<string, unknown>
  headers: Record<string, string>
  auth: Auth | null
  now: number
}

const ROLE_LABEL: Record<DemoRole, string> = {
  CUSTOMER: '구매자',
  SELLER: '판매자',
  ADMIN: '관리자',
  PENDING_SELLER: '승인 대기 판매자',
}

/** 로그인과 역할을 확인한다. 비로그인은 401, 다른 역할은 403 */
export function requireRole(ctx: Ctx, ...roles: DemoRole[]): Auth {
  if (!ctx.auth) return fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.')
  if (roles.length > 0 && !roles.includes(ctx.auth.role)) {
    const allowed = roles.map((role) => ROLE_LABEL[role]).join(', ')
    return forbidden(`${allowed} 계정만 이용할 수 있습니다. (현재: ${ROLE_LABEL[ctx.auth.role]})`)
  }
  return ctx.auth
}

export function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  )
}

export const nowIso = (ctx: Ctx) => new Date(ctx.now).toISOString()

// ---------- 입력값 읽기 ----------

export function str(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  return String(value)
}

export function requiredStr(body: Record<string, unknown>, key: string, message?: string): string {
  const value = str(body, key)
  if (value === undefined || value.trim() === '') return badRequest(message)
  return value
}

export function num(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key]
  if (value === undefined || value === null || value === '') return undefined
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return badRequest()
  return parsed
}

export function requiredNum(body: Record<string, unknown>, key: string, message?: string): number {
  const value = num(body, key)
  if (value === undefined) return badRequest(message)
  return value
}

export function intQuery(ctx: Ctx, key: string, fallback: number) {
  const value = ctx.query[key]
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback
}

// ---------- 페이지 ----------

/**
 * 백엔드 CursorResponse와 같은 모양. 기본 정렬은 createdAt, id 내림차순이며
 * nextCursor는 마지막 항목의 정렬 값, nextIdAfter는 마지막 항목 ID다.
 */
export function cursorPage<T>(
  ctx: Ctx,
  items: T[],
  options: {
    id: (item: T) => string
    sortValue: (item: T) => number
    toCursor?: (item: T) => string
    parseCursor?: (cursor: string) => number
    sortBy?: string
    direction?: 'ASC' | 'DESC'
    defaultSize?: number
  },
) {
  const direction = options.direction ?? 'DESC'
  const sign = direction === 'DESC' ? -1 : 1
  const size = Math.max(1, intQuery(ctx, 'size', options.defaultSize ?? 10))
  const sorted = [...items].sort((a, b) => {
    const diff = options.sortValue(a) - options.sortValue(b)
    if (diff !== 0) return diff * sign
    return options.id(a) < options.id(b) ? -sign : options.id(a) > options.id(b) ? sign : 0
  })
  const cursor = ctx.query.cursor
  const cursorId = ctx.query.cursorId
  let start = 0
  if (cursor && cursorId) {
    const parse = options.parseCursor ?? ((value: string) => Date.parse(value))
    const cursorValue = parse(cursor)
    start = sorted.findIndex((item) => {
      const value = options.sortValue(item)
      if (value !== cursorValue) return (value - cursorValue) * sign > 0
      return (options.id(item) < cursorId ? -sign : options.id(item) > cursorId ? sign : 0) > 0
    })
    if (start === -1) start = sorted.length
  }
  const content = sorted.slice(start, start + size)
  const hasNext = start + size < sorted.length
  const last = content[content.length - 1]
  const toCursor =
    options.toCursor ?? ((item: T) => new Date(options.sortValue(item)).toISOString())
  return {
    content,
    pageInfo: {
      paginationType: 'CURSOR',
      nextCursor: hasNext && last ? toCursor(last) : null,
      nextIdAfter: hasNext && last ? options.id(last) : null,
      hasNext,
      sortBy: options.sortBy ?? 'createdAt',
      sortDirection: direction,
    },
  }
}

/** 백엔드 OffsetResponse와 같은 모양. oneBased면 page=1이 첫 페이지 (상품, 재고 API) */
export function offsetPage<T>(
  ctx: Ctx,
  items: T[],
  options: { oneBased?: boolean; defaultSize?: number; sort?: string } = {},
) {
  const size = Math.max(1, intQuery(ctx, 'size', options.defaultSize ?? 10))
  const firstPage = options.oneBased ? 1 : 0
  const page = Math.max(firstPage, intQuery(ctx, 'page', firstPage))
  const index = page - firstPage
  const content = items.slice(index * size, index * size + size)
  const totalElements = items.length
  const totalPages = Math.ceil(totalElements / size)
  return {
    content,
    pageInfo: {
      paginationType: 'OFFSET',
      page,
      size,
      sort: options.sort ?? 'createdAt',
      direction: 'DESC',
      totalElements,
      totalPages,
      last: index + 1 >= totalPages,
    },
  }
}

export const byCreatedDesc = <T extends { createdAt: string }>(items: T[]) =>
  [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

