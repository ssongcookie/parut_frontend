import type { DemoRole } from './types'

// 서명 없는 가짜 JWT. authStorage.getRole()이 payload의 role을 읽을 수 있으면 충분하다.
const ACCESS_TTL_SEC = 12 * 60 * 60
const REFRESH_TTL_SEC = 7 * 24 * 60 * 60

type TokenPayload = {
  sub: string
  role: DemoRole
  exp: number
  iat: number
  typ: 'access' | 'refresh'
}

function base64UrlEncode(value: string) {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlDecode(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  return atob(padded)
}

function sign(payload: TokenPayload) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'none', typ: 'JWT' }))
  return `${header}.${base64UrlEncode(JSON.stringify(payload))}.demo`
}

export function issueTokens(userId: string, role: DemoRole, nowMs = Date.now()) {
  const iat = Math.floor(nowMs / 1000)
  return {
    accessToken: sign({ sub: userId, role, iat, exp: iat + ACCESS_TTL_SEC, typ: 'access' }),
    refreshToken: sign({ sub: userId, role, iat, exp: iat + REFRESH_TTL_SEC, typ: 'refresh' }),
  }
}

export function parseToken(token: string | null | undefined): TokenPayload | null {
  if (!token) return null
  const raw = token.startsWith('Bearer ') ? token.slice(7) : token
  const parts = raw.split('.')
  if (parts.length !== 3) return null
  try {
    const payload = JSON.parse(base64UrlDecode(parts[1])) as Partial<TokenPayload>
    if (typeof payload.sub !== 'string' || typeof payload.role !== 'string') return null
    if (typeof payload.exp !== 'number') return null
    return payload as TokenPayload
  } catch {
    return null
  }
}
