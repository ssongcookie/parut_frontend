import { authStorage } from '../lib/api'
import { DEMO_IDS, DEMO_PROFILES } from './seed'
import { resetState } from './store'
import { issueTokens } from './token'

export type DemoSwitchRole = 'GUEST' | 'CUSTOMER' | 'SELLER' | 'ADMIN'

export const demoAccounts = [
  {
    role: 'CUSTOMER',
    label: '구매자',
    name: DEMO_PROFILES.customer.name,
    username: DEMO_PROFILES.customer.username,
    description: '상품, 타임딜 주문과 결제, 취소, 환불 요청, 구매 확정',
  },
  {
    role: 'SELLER',
    label: '판매자',
    name: DEMO_PROFILES.seller.companyName,
    username: DEMO_PROFILES.seller.loginId,
    description: '상품, 재고, 타임딜 관리, 발송 처리, 환불 승인과 거절, 정산 조회',
  },
  {
    role: 'ADMIN',
    label: '관리자',
    name: DEMO_PROFILES.admin.name,
    username: DEMO_PROFILES.admin.username,
    description: '판매자 입점 승인, 배송, 환불 현황, 정산 완료 처리',
  },
] as const satisfies ReadonlyArray<{
  role: Exclude<DemoSwitchRole, 'GUEST'>
  label: string
  name: string
  username: string
  description: string
}>

const USER_ID_BY_ROLE = {
  CUSTOMER: DEMO_IDS.customer,
  SELLER: DEMO_IDS.seller,
  ADMIN: DEMO_IDS.admin,
} as const

/** 데모 계정으로 바로 전환한다. GUEST면 로그아웃 상태로 만든다. 화면 데이터 갱신은 호출한 쪽이 맡는다. */
export function switchDemoRole(role: DemoSwitchRole) {
  if (role === 'GUEST') {
    authStorage.clear()
    return
  }
  const tokens = issueTokens(USER_ID_BY_ROLE[role], role)
  authStorage.setTokens(tokens.accessToken, tokens.refreshToken)
}

/** 데모에서 바꾼 데이터(주문, 상품 등)를 모두 지우고 처음 시드 상태로 되돌린다. 로그인 상태는 유지한다. */
export function resetDemo() {
  resetState()
}
