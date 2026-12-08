import { DEMO_STORAGE_KEY } from './config'
import { createSeed } from './seed'
import type { DemoState } from './types'

let state: DemoState | null = null

function hasStorage() {
  try {
    return typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}

// blob: URL은 새로고침하면 사라지므로 저장본에서 읽을 때 비운다.
function dropBlobUrls(loaded: DemoState) {
  const clean = <T extends { imageUrl: string | null }>(item: T) => {
    if (item.imageUrl?.startsWith('blob:')) item.imageUrl = null
  }
  loaded.products.forEach(clean)
  loaded.timeDeals.forEach(clean)
  loaded.images = loaded.images.filter((image) => !image.imageUrl.startsWith('blob:'))
}

function load(): DemoState | null {
  if (!hasStorage()) return null
  const raw = localStorage.getItem(DEMO_STORAGE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as DemoState
    if (parsed?.version !== 1 || !Array.isArray(parsed.products)) return null
    dropBlobUrls(parsed)
    return parsed
  } catch {
    return null
  }
}

export function getState(): DemoState {
  if (!state) {
    state = load() ?? createSeed()
    saveState()
  }
  return state
}

export function saveState() {
  if (!state || !hasStorage()) return
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 저장 공간이 부족하면 메모리 상태만 유지한다.
  }
}

/** 요청 처리 중 오류가 나면 요청 전 상태로 되돌린다. */
export function replaceState(next: DemoState) {
  state = next
}

/** 저장된 데모 상태를 지우고 다음 요청에서 시드부터 다시 시작한다. */
export function resetState() {
  state = null
  if (hasStorage()) localStorage.removeItem(DEMO_STORAGE_KEY)
}
