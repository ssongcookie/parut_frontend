import {
  badRequest,
  byCreatedDesc,
  conflict,
  cursorPage,
  fail,
  forbidden,
  newId,
  notFound,
  nowIso,
  offsetPage,
  requireRole,
  requiredStr,
  str,
  type Ctx,
} from '../http'
import { route, type Route } from '../router'
import { DEMO_IDS } from '../seed'
import { issueTokens, parseToken } from '../token'
import type { DemoAddress, DemoSeller, DemoState, DemoUser } from '../types'

// ---------- 응답 모양 ----------

const userResponse = (user: DemoUser) => ({
  id: user.id,
  username: user.username,
  name: user.name,
  slackId: user.slackId,
  createdAt: user.createdAt,
  deletedAt: user.deletedAt,
})

const sellerResponse = (seller: DemoSeller) => ({
  id: seller.id,
  loginId: seller.loginId,
  companyName: seller.companyName,
  bizRegNo: seller.bizRegNo,
  repName: seller.repName,
  bizAddress: seller.bizAddress,
  managerName: seller.managerName,
  managerPhone: seller.managerPhone,
  managerEmail: seller.managerEmail,
  slackId: seller.slackId,
  status: seller.status,
  createdAt: seller.createdAt,
})

const addressResponse = (address: DemoAddress) => ({
  addressId: address.addressId,
  addressName: address.addressName,
  recipientName: address.recipientName,
  recipientPhone: address.recipientPhone,
  zipCode: address.zipCode,
  addressBase: address.addressBase,
  addressDetail: address.addressDetail,
  defaultAddress: address.defaultAddress,
})

// ---------- 인증 ----------

function findUser(state: DemoState, userId: string) {
  const user = state.users.find((candidate) => candidate.id === userId && !candidate.deletedAt)
  return user ?? notFound('USER_NOT_FOUND', '사용자를 찾을 수 없습니다.')
}

function findSeller(state: DemoState, sellerId: string) {
  const seller = state.sellers.find((candidate) => candidate.id === sellerId)
  return seller ?? notFound('SELLER_NOT_FOUND', '판매자를 찾을 수 없습니다.')
}

function loginUser(ctx: Ctx, state: DemoState) {
  // 데모: 아무 계정이나 받는다. 가입한 아이디면 그 사용자로, 아니면 데모 구매자로 로그인한다.
  const username = str(ctx.body, 'username')
  const user = state.users.find((candidate) => candidate.username === username && !candidate.deletedAt)
  return issueTokens(user?.id ?? DEMO_IDS.customer, 'CUSTOMER', ctx.now)
}

function loginSeller(ctx: Ctx, state: DemoState) {
  const username = str(ctx.body, 'username')
  const seller = state.sellers.find((candidate) => candidate.loginId === username)
  if (!seller) return issueTokens(DEMO_IDS.seller, 'SELLER', ctx.now)
  // 승인 전이거나 반려된 판매자는 제한된 역할(PENDING_SELLER)로 로그인된다.
  return issueTokens(seller.id, seller.status === 'APPROVED' ? 'SELLER' : 'PENDING_SELLER', ctx.now)
}

function signup(ctx: Ctx, state: DemoState) {
  const username = requiredStr(ctx.body, 'username', '아이디를 입력해 주세요.')
  requiredStr(ctx.body, 'password', '비밀번호를 입력해 주세요.')
  const name = requiredStr(ctx.body, 'name', '이름을 입력해 주세요.')
  if (state.users.some((user) => user.username === username)) {
    conflict('DUPLICATE_USERNAME', '이미 사용 중인 사용자명입니다.')
  }
  state.users.push({
    id: newId(),
    username,
    name,
    slackId: str(ctx.body, 'slackId') || null,
    createdAt: nowIso(ctx),
    deletedAt: null,
  })
  return null
}

function reissue(ctx: Ctx) {
  const payload = parseToken(ctx.headers['refresh-token'])
  if (!payload || payload.typ !== 'refresh' || payload.exp * 1000 <= ctx.now) {
    return fail(401, 'INVALID_REFRESH_TOKEN', '유효하지 않거나 만료된 리프레시 토큰입니다. 다시 로그인해주세요.')
  }
  return issueTokens(payload.sub, payload.role, ctx.now)
}

// ---------- 사용자 ----------

function hasActiveOrder(state: DemoState, userId: string) {
  return state.orders.some(
    (order) =>
      order.userId === userId &&
      order.orderStatus === 'PAID' &&
      order.deliveryGroups.some((group) =>
        group.items.some((item) => item.itemStatus === 'ORDERED' || item.itemStatus === 'REFUND_REQUESTED'),
      ),
  )
}

function assertSelfOrAdmin(ctx: Ctx, targetId: string) {
  const auth = requireRole(ctx, 'CUSTOMER', 'ADMIN')
  if (auth.role === 'CUSTOMER' && auth.userId !== targetId) {
    forbidden('사용자 관리 권한이 없습니다.', 'USER_ACCESS_DENIED')
  }
}

// ---------- 배송지 ----------

function myAddresses(state: DemoState, userId: string) {
  return state.addresses
    .filter((address) => address.userId === userId)
    .sort((a, b) => Number(b.defaultAddress) - Number(a.defaultAddress) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

function findMyAddress(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const address = state.addresses.find(
    (candidate) => candidate.addressId === ctx.params.addressId && candidate.userId === userId,
  )
  return address ?? notFound('ADDRESS_NOT_FOUND', '배송지를 찾을 수 없습니다.')
}

const ADDRESS_FIELDS = ['addressName', 'recipientName', 'recipientPhone', 'zipCode', 'addressBase', 'addressDetail'] as const

// ---------- 판매자 ----------

const SELLER_APPLY_FIELDS = [
  'loginId',
  'password',
  'companyName',
  'bizRegNo',
  'repName',
  'bizAddress',
  'managerName',
  'managerPhone',
  'managerEmail',
] as const

// ---------- 라우트 ----------

export const accountRoutes: Route[] = [
  route('POST', '/api/v1/auth/signup', signup),
  route('POST', '/api/v1/auth/login/user', loginUser),
  route('POST', '/api/v1/auth/login/seller', loginSeller),
  route('POST', '/api/v1/auth/login/admin', (ctx) => issueTokens(DEMO_IDS.admin, 'ADMIN', ctx.now)),
  route('POST', '/api/v1/auth/reissue', reissue),
  route('POST', '/api/v1/auth/logout', (ctx) => {
    requireRole(ctx)
    return null
  }),

  route('GET', '/api/v1/users/me', (ctx, state) => {
    const { userId } = requireRole(ctx, 'CUSTOMER')
    return userResponse(findUser(state, userId))
  }),
  route('GET', '/api/v1/users', (ctx, state) => {
    requireRole(ctx, 'ADMIN')
    const keyword = ctx.query.search ?? ctx.query.keyword
    const users = byCreatedDesc(state.users.filter((user) => !user.deletedAt)).filter(
      (user) => !keyword || user.username.includes(keyword) || user.name.includes(keyword),
    )
    return offsetPage(ctx, users.map(userResponse))
  }),
  route('GET', '/api/v1/users/:userId', (ctx, state) => {
    requireRole(ctx, 'ADMIN')
    return userResponse(findUser(state, ctx.params.userId))
  }),
  route('PATCH', '/api/v1/users/:userId', (ctx, state) => {
    assertSelfOrAdmin(ctx, ctx.params.userId)
    const user = findUser(state, ctx.params.userId)
    const name = str(ctx.body, 'name')
    if (name !== undefined) {
      if (!name.trim()) badRequest('이름을 입력해 주세요.')
      user.name = name
    }
    if (ctx.body.slackId !== undefined) user.slackId = str(ctx.body, 'slackId') || null
    return userResponse(user)
  }),
  route('DELETE', '/api/v1/users/:userId', (ctx, state) => {
    assertSelfOrAdmin(ctx, ctx.params.userId)
    const user = findUser(state, ctx.params.userId)
    if (hasActiveOrder(state, user.id)) {
      conflict('ACTIVE_ORDER_EXISTS', '진행 중인 주문이 있어 탈퇴할 수 없습니다.')
    }
    user.deletedAt = nowIso(ctx)
    return { id: user.id, deletedAt: user.deletedAt }
  }),

  route('GET', '/api/v1/users/me/addresses', (ctx, state) => {
    const { userId } = requireRole(ctx, 'CUSTOMER')
    return myAddresses(state, userId).map(addressResponse)
  }),
  route('POST', '/api/v1/users/me/addresses', (ctx, state) => {
    const { userId } = requireRole(ctx, 'CUSTOMER')
    requiredStr(ctx.body, 'recipientName', '받는 분을 입력해 주세요.')
    requiredStr(ctx.body, 'recipientPhone', '연락처를 입력해 주세요.')
    requiredStr(ctx.body, 'zipCode', '우편번호를 입력해 주세요.')
    requiredStr(ctx.body, 'addressBase', '주소를 입력해 주세요.')
    const mine = myAddresses(state, userId)
    const markDefault = mine.length === 0 || ctx.body.defaultAddress === true
    if (markDefault) mine.forEach((address) => (address.defaultAddress = false))
    const address: DemoAddress = {
      addressId: newId(),
      userId,
      addressName: str(ctx.body, 'addressName') ?? null,
      recipientName: str(ctx.body, 'recipientName') ?? null,
      recipientPhone: str(ctx.body, 'recipientPhone') ?? null,
      zipCode: str(ctx.body, 'zipCode') ?? null,
      addressBase: str(ctx.body, 'addressBase') ?? null,
      addressDetail: str(ctx.body, 'addressDetail') ?? null,
      defaultAddress: markDefault,
      createdAt: nowIso(ctx),
    }
    state.addresses.push(address)
    return addressResponse(address)
  }),
  route('PATCH', '/api/v1/users/me/addresses/:addressId/default', (ctx, state) => {
    const address = findMyAddress(ctx, state)
    if (!address.defaultAddress) {
      myAddresses(state, address.userId).forEach((candidate) => (candidate.defaultAddress = false))
      address.defaultAddress = true
    }
    return addressResponse(address)
  }),
  route('PATCH', '/api/v1/users/me/addresses/:addressId', (ctx, state) => {
    const address = findMyAddress(ctx, state)
    for (const field of ADDRESS_FIELDS) {
      if (ctx.body[field] !== undefined) address[field] = str(ctx.body, field) ?? null
    }
    return addressResponse(address)
  }),
  route('DELETE', '/api/v1/users/me/addresses/:addressId', (ctx, state) => {
    const address = findMyAddress(ctx, state)
    state.addresses = state.addresses.filter((candidate) => candidate !== address)
    // 기본 배송지를 지우면 가장 최근 배송지가 기본이 된다.
    if (address.defaultAddress) {
      const next = myAddresses(state, address.userId)[0]
      if (next) next.defaultAddress = true
    }
    return { addressId: address.addressId, deletedAt: nowIso(ctx) }
  }),

  route('POST', '/api/v1/sellers/apply', (ctx, state) => {
    for (const field of SELLER_APPLY_FIELDS) requiredStr(ctx.body, field, '입점 신청 항목을 모두 입력해 주세요.')
    const loginId = str(ctx.body, 'loginId')!
    if (state.sellers.some((seller) => seller.loginId === loginId)) {
      conflict('DUPLICATE_USERNAME', '이미 사용 중인 사용자명입니다.')
    }
    const seller: DemoSeller = {
      id: newId(),
      loginId,
      companyName: str(ctx.body, 'companyName')!,
      bizRegNo: str(ctx.body, 'bizRegNo')!,
      repName: str(ctx.body, 'repName')!,
      bizAddress: str(ctx.body, 'bizAddress')!,
      managerName: str(ctx.body, 'managerName')!,
      managerPhone: str(ctx.body, 'managerPhone')!,
      managerEmail: str(ctx.body, 'managerEmail')!,
      slackId: str(ctx.body, 'slackId') || null,
      status: 'PENDING',
      rejectReason: null,
      processedAt: null,
      createdAt: nowIso(ctx),
    }
    state.sellers.push(seller)
    return sellerResponse(seller)
  }),
  route('GET', '/api/v1/sellers/me/application', (ctx, state) => {
    const { userId } = requireRole(ctx, 'SELLER', 'PENDING_SELLER')
    const seller = findSeller(state, userId)
    return { status: seller.status, rejectReason: seller.rejectReason, processedAt: seller.processedAt }
  }),
  route('GET', '/api/v1/sellers/me', (ctx, state) => {
    const { userId } = requireRole(ctx, 'SELLER', 'PENDING_SELLER')
    return sellerResponse(findSeller(state, userId))
  }),
  route('GET', '/api/v1/sellers/applications', (ctx, state) => {
    requireRole(ctx, 'ADMIN')
    const keyword = ctx.query.keyword?.trim()
    const sellers = byCreatedDesc(state.sellers).filter(
      (seller) => !keyword || seller.companyName.includes(keyword) || seller.managerName.includes(keyword),
    )
    return offsetPage(ctx, sellers.map(sellerResponse))
  }),
  route('PATCH', '/api/v1/sellers/applications/:applicationId', (ctx, state) => {
    requireRole(ctx, 'ADMIN')
    const seller = findSeller(state, ctx.params.applicationId)
    const status = str(ctx.body, 'status')
    if (status !== 'APPROVED' && status !== 'REJECTED') return badRequest('처리 상태는 APPROVED 또는 REJECTED여야 합니다.')
    const rejectReason = str(ctx.body, 'rejectReason')?.trim() || null
    if (status === 'REJECTED' && !rejectReason) badRequest('반려 사유를 입력해 주세요.')
    seller.status = status
    seller.rejectReason = status === 'REJECTED' ? rejectReason : null
    seller.processedAt = nowIso(ctx)
    return sellerResponse(seller)
  }),
  route('PATCH', '/api/v1/sellers/:sellerId', (ctx, state) => {
    const auth = requireRole(ctx, 'SELLER', 'PENDING_SELLER', 'ADMIN')
    if (auth.role !== 'ADMIN' && auth.userId !== ctx.params.sellerId) {
      forbidden('판매자 관리 권한이 없습니다.', 'SELLER_ACCESS_DENIED')
    }
    const seller = findSeller(state, ctx.params.sellerId)
    for (const field of ['companyName', 'bizAddress', 'managerName', 'managerPhone', 'managerEmail'] as const) {
      const value = str(ctx.body, field)
      if (value !== undefined && value.trim()) seller[field] = value
    }
    if (ctx.body.slackId !== undefined) seller.slackId = str(ctx.body, 'slackId') || null
    // 반려된 판매자가 정보를 고치면 재신청(PENDING)으로 바뀐다.
    if (seller.status === 'REJECTED') {
      seller.status = 'PENDING'
      seller.rejectReason = null
    }
    return sellerResponse(seller)
  }),

  route('GET', '/api/v1/notifications', (ctx, state) => {
    const { userId } = requireRole(ctx)
    const isRead = ctx.query.isRead
    const type = ctx.query.type
    const mine = state.notifications.filter(
      (notification) =>
        notification.userId === userId &&
        (isRead === undefined || String(notification.read) === isRead) &&
        (!type || notification.type === type),
    )
    const page = cursorPage(ctx, mine, {
      id: (item) => item.notificationId,
      sortValue: (item) => Date.parse(item.createdAt),
    })
    return {
      ...page,
      content: page.content.map(({ userId: _owner, ...notification }) => notification),
    }
  }),
  route('GET', '/api/v1/notifications/unread-count', (ctx, state) => {
    const { userId } = requireRole(ctx)
    return { count: state.notifications.filter((item) => item.userId === userId && !item.read).length }
  }),
  route('PATCH', '/api/v1/notifications/:notificationId/read', (ctx, state) => {
    const { userId } = requireRole(ctx)
    const notification = state.notifications.find((item) => item.notificationId === ctx.params.notificationId)
    if (!notification) return notFound('NOTIFICATION_NOT_FOUND', '알림을 찾을 수 없습니다.')
    if (notification.userId !== userId) forbidden('알림에 접근할 권한이 없습니다.', 'NOTIFICATION_ACCESS_DENIED')
    if (!notification.read) {
      notification.read = true
      notification.readAt = nowIso(ctx)
    }
    return null
  }),

  route('POST', '/api/v1/notification-subscriptions/time-deals', (ctx, state) => {
    const { userId } = requireRole(ctx, 'CUSTOMER')
    const timeDealId = requiredStr(ctx.body, 'timeDealId', '타임딜 ID는 필수입니다.')
    const existing = state.subscriptions.find((item) => item.userId === userId && item.timeDealId === timeDealId)
    if (existing) existing.subscribed = true
    else state.subscriptions.push({ userId, timeDealId, subscribed: true })
    return { timeDealId, subscribed: true }
  }),
  route('PATCH', '/api/v1/notification-subscriptions/time-deals/:timeDealId/unsubscribe', (ctx, state) => {
    const { userId } = requireRole(ctx, 'CUSTOMER')
    const existing = state.subscriptions.find(
      (item) => item.userId === userId && item.timeDealId === ctx.params.timeDealId,
    )
    if (!existing) return notFound('TIME_DEAL_SUBSCRIPTION_NOT_FOUND', '타임딜 알림 신청 내역을 찾을 수 없습니다.')
    existing.subscribed = false
    return null
  }),
  route('GET', '/api/v1/notification-subscriptions/time-deals/:timeDealId', (ctx, state) => {
    const { userId } = requireRole(ctx, 'CUSTOMER')
    const subscribed = state.subscriptions.some(
      (item) => item.userId === userId && item.timeDealId === ctx.params.timeDealId && item.subscribed,
    )
    return { timeDealId: ctx.params.timeDealId, subscribed }
  }),
]
