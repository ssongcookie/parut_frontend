import type { Ctx } from './http'
import type { DemoState } from './types'

export type Handler = (ctx: Ctx, state: DemoState) => unknown

export type Route = {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  handler: Handler
}

export function route(method: Route['method'], path: string, handler: Handler): Route {
  return { method, path, handler }
}

/** '/api/v1/orders/:orderId' 같은 패턴을 경로와 맞춰 본다. 먼저 등록한 경로가 이긴다. */
export function matchRoute(routes: Route[], method: string, path: string) {
  const segments = path.split('/').filter(Boolean)
  for (const candidate of routes) {
    if (candidate.method !== method) continue
    const pattern = candidate.path.split('/').filter(Boolean)
    if (pattern.length !== segments.length) continue
    const params: Record<string, string> = {}
    let matched = true
    for (let i = 0; i < pattern.length; i += 1) {
      if (pattern[i].startsWith(':')) params[pattern[i].slice(1)] = decodeURIComponent(segments[i])
      else if (pattern[i] !== segments[i]) {
        matched = false
        break
      }
    }
    if (matched) return { route: candidate, params }
  }
  return null
}
