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

const MIN = 60 * 1000
// 이만큼 지난 저장본을 다시 열면 시드 타임딜 기간을 지금 기준으로 옮긴다.
// 가장 먼저 끝나는 시드 타임딜(50분 뒤 마감)보다 짧게 둔다.
const SHIFT_AFTER_MS = 30 * MIN
const SEED_TIME_DEAL_IDS = new Set(createSeed(0).timeDeals.map((deal) => deal.timeDealId))

// 시드 타임딜은 처음 방문 시각 기준이라 시간이 지나면 진행 중 타임딜이 모두 끝난다.
// 지난 시간만큼 시드 타임딜 기간을 뒤로 밀고 상태를 다시 계산해 진행 중, 오픈 예정 화면을 유지한다.
// 사용자가 만든 타임딜, 중지하거나 삭제한 타임딜, 주문 기록은 건드리지 않는다.
function shiftSeedTimeDeals(loaded: DemoState, nowMs: number) {
  const elapsed = nowMs - Date.parse(loaded.seededAt)
  if (!Number.isFinite(elapsed) || elapsed < SHIFT_AFTER_MS) return
  const shift = (value: string) => new Date(Date.parse(value) + elapsed).toISOString()
  for (const deal of loaded.timeDeals) {
    if (!SEED_TIME_DEAL_IDS.has(deal.timeDealId) || deal.deleted || deal.status === 'STOPPED') continue
    deal.startAt = shift(deal.startAt)
    deal.endAt = shift(deal.endAt)
    const start = Date.parse(deal.startAt)
    const end = Date.parse(deal.endAt)
    deal.status = nowMs < start ? 'SCHEDULED' : nowMs < end ? 'ACTIVE' : 'ENDED'
  }
  loaded.seededAt = new Date(nowMs).toISOString()
}

function load(): DemoState | null {
  if (!hasStorage()) return null
  const raw = localStorage.getItem(DEMO_STORAGE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as DemoState
    if (parsed?.version !== 2 || !Array.isArray(parsed.products)) return null
    dropBlobUrls(parsed)
    shiftSeedTimeDeals(parsed, Date.now())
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
