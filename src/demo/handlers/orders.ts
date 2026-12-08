import { AUTO_DELIVER_AFTER_MS } from '../config'
import {
  allItems,
  changeStock,
  confirmItem,
  findItem,
  findProduct,
  findStock,
  findTimeDeal,
  isCancelable,
  isRefundable,
  restoreItemStock,
  updateSaleStatus,
} from '../domain'
import {
  badRequest,
  byCreatedDesc,
  conflict,
  cursorPage,
  forbidden,
  newId,
  notFound,
  nowIso,
  offsetPage,
  requireRole,
  requiredNum,
  requiredStr,
  str,
  type Ctx,
} from '../http'
import { route, type Route } from '../router'
import type {
  DemoDelivery,
  DemoDeliveryGroup,
  DemoOrder,
  DemoOrderItem,
  DemoRecipient,
  DemoRefund,
  DemoSettlement,
  DemoState,
} from '../types'

const DELIVERY_FEE_PER_SELLER = 3000
const MAX_SELLER_COUNT = 5
const ORDER_TTL_MS = 24 * 60 * 60_000
const REFUND_WINDOW_MS = 7 * 24 * 60 * 60_000

// ---------- 응답 모양 ----------

const createResponse = (order: DemoOrder) => ({
  orderId: order.orderId,
  orderNo: order.orderNo,
  orderType: order.orderType,
  orderStatus: order.orderStatus,
  totalProductAmount: order.totalProductAmount,
  totalDeliveryFee: order.totalDeliveryFee,
  totalPaymentAmount: order.totalProductAmount + order.totalDeliveryFee,
  expiresAt: order.expiresAt,
  orderedAt: order.orderedAt,
})

function detailResponse(order: DemoOrder) {
  return {
    ...createResponse(order),
    canceledAmount: order.canceledAmount,
    paidAt: order.paidAt,
    recipient: order.recipient,
    payment: order.payment
      ? {
          paymentId: order.payment.paymentId,
          paymentStatus: order.payment.paymentStatus,
          paymentMethod: order.payment.paymentMethod,
          totalAmount: order.payment.totalAmount,
          canceledAmount: order.payment.canceledAmount,
          approvedAt: order.payment.approvedAt,
          receiptUrl: order.payment.receiptUrl,
        }
      : null,
    cancels: order.cancels,
    deliveryGroups: order.deliveryGroups.map((group) => ({
      deliveryGroupId: group.deliveryGroupId,
      sellerId: group.sellerId,
      groupStatus: group.groupStatus,
      productAmount: group.productAmount,
      deliveryFee: group.deliveryFee,
      items: group.items.map((item) => ({
        orderItemId: item.orderItemId,
        productId: item.productId,
        timeDealId: item.timeDealId,
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        itemStatus: item.itemStatus,
        cancelable: isCancelable(item, group),
        refundable: isRefundable(item, group),
        confirmedAt: item.confirmedAt,
      })),
    })),
  }
}

const deliveryResponse = (delivery: DemoDelivery) => ({
  deliveryId: delivery.deliveryId,
  deliveryGroupId: delivery.deliveryGroupId,
  status: delivery.status,
  trackingNumber: delivery.trackingNumber,
  shippedAt: delivery.shippedAt,
  deliveredAt: delivery.deliveredAt,
})

const adminDeliveryResponse = (delivery: DemoDelivery) => ({
  deliveryId: delivery.deliveryId,
  deliveryGroupId: delivery.deliveryGroupId,
  orderId: delivery.orderId,
  customerId: delivery.customerId,
  sellerId: delivery.sellerId,
  status: delivery.status,
  trackingNumber: delivery.trackingNumber,
  shippedAt: delivery.shippedAt,
  deliveredAt: delivery.deliveredAt,
})

const refundResponse = (refund: DemoRefund) => ({
  refundId: refund.refundId,
  orderItemId: refund.orderItemId,
  status: refund.status,
  refundAmount: refund.refundAmount,
  reason: refund.reason,
  rejectionReason: refund.rejectionReason,
  requestedAt: refund.requestedAt,
  canceledAt: refund.canceledAt,
  processedAt: refund.processedAt,
  processedBy: refund.processedBy,
})

const adminRefundResponse = (refund: DemoRefund) => ({
  ...refundResponse(refund),
  customerId: refund.customerId,
  sellerId: refund.sellerId,
})

const sellerSettlementResponse = (settlement: DemoSettlement) => ({
  settlementId: settlement.settlementId,
  orderItemId: settlement.orderItemId,
  salesAmount: settlement.salesAmount,
  settlementAmount: settlement.settlementAmount,
  status: settlement.status,
  eligibleAt: settlement.eligibleAt,
  settledAt: settlement.settledAt,
})

const adminSettlementResponse = (settlement: DemoSettlement) => ({
  ...sellerSettlementResponse(settlement),
  sellerId: settlement.sellerId,
  processedBy: settlement.processedBy,
  createdAt: settlement.createdAt,
})

// ---------- 공통 ----------

function findOrder(state: DemoState, orderId: string) {
  const order = state.orders.find((candidate) => candidate.orderId === orderId)
  return order ?? notFound('ORDER_NOT_FOUND', '주문을 찾을 수 없습니다.')
}

function findMyOrder(ctx: Ctx, state: DemoState, userId: string) {
  const order = findOrder(state, ctx.params.orderId)
  if (order.userId !== userId) forbidden('본인의 주문만 조회할 수 있습니다.', 'ORDER_ACCESS_DENIED')
  return order
}

function readRecipient(body: Record<string, unknown>): DemoRecipient {
  const raw = (body.recipient ?? body) as Record<string, unknown>
  const recipient: DemoRecipient = {
    recipientName: requiredStr(raw, 'recipientName', '받는 분 이름을 입력해 주세요.'),
    recipientPhone: requiredStr(raw, 'recipientPhone', '받는 분 연락처를 입력해 주세요.'),
    zipCode: requiredStr(raw, 'zipCode', '우편번호를 입력해 주세요.'),
    addressBase: requiredStr(raw, 'addressBase', '배송 주소를 입력해 주세요.'),
  }
  const detail = str(raw, 'addressDetail')
  const request = str(raw, 'deliveryRequest')
  if (detail) recipient.addressDetail = detail
  if (request) recipient.deliveryRequest = request
  return recipient
}

function orderNo(now: number) {
  const date = new Date(now + 9 * 60 * 60_000).toISOString().slice(0, 10).replace(/-/g, '')
  return `ORD-${date}-${newId().replace(/-/g, '').slice(0, 8).toUpperCase()}`
}

function newOrder(ctx: Ctx, userId: string, orderType: DemoOrder['orderType'], groups: DemoDeliveryGroup[]): DemoOrder {
  const totalProductAmount = groups.reduce((sum, group) => sum + group.productAmount, 0)
  return {
    orderId: newId(),
    orderNo: orderNo(ctx.now),
    userId,
    orderType,
    // 재고 선점까지 한 번에 끝난 상태로 응답한다 (CREATED → STOCK_RESERVED)
    orderStatus: 'STOCK_RESERVED',
    totalProductAmount,
    totalDeliveryFee: groups.reduce((sum, group) => sum + group.deliveryFee, 0),
    canceledAmount: 0,
    expiresAt: new Date(ctx.now + ORDER_TTL_MS).toISOString(),
    orderedAt: nowIso(ctx),
    paidAt: null,
    recipient: readRecipient(ctx.body),
    payment: null,
    cancels: [],
    deliveryGroups: groups,
  }
}

function newItem(input: Omit<DemoOrderItem, 'orderItemId' | 'itemStatus' | 'confirmedAt'>): DemoOrderItem {
  return { ...input, orderItemId: newId(), itemStatus: 'ORDERED', confirmedAt: null }
}

// ---------- 주문 ----------

function createOrder(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const items = ctx.body.items
  if (!Array.isArray(items) || items.length === 0) return badRequest('주문할 상품을 선택해 주세요.')
  const lines = items.map((raw) => {
    const line = raw as Record<string, unknown>
    const productId = requiredStr(line, 'productId', '상품 ID는 필수입니다.')
    const quantity = requiredNum(line, 'quantity', '주문 수량을 입력해 주세요.')
    if (!Number.isInteger(quantity) || quantity <= 0) badRequest('주문 수량은 1개 이상이어야 합니다.')
    const product = findProduct(state, productId)
    const stock = findStock(state, productId)
    if (product.status !== 'ON_SALE') conflict('PRODUCT_UNAVAILABLE', `판매 중이 아닌 상품입니다. (${product.name})`)
    if (stock.availableQuantity < quantity) {
      conflict('STOCK_SHORTAGE', `재고가 부족합니다. (${product.name}, 남은 수량 ${stock.availableQuantity}개)`)
    }
    return { product, quantity }
  })
  const sellerIds = [...new Set(lines.map((line) => line.product.sellerId))]
  if (sellerIds.length > MAX_SELLER_COUNT) {
    badRequest('한 번에 주문할 수 있는 판매자 수를 초과했습니다.', 'TOO_MANY_SELLERS')
  }
  readRecipient(ctx.body)
  // 판매자마다 배송 그룹 하나, 배송비 3,000원
  const groups: DemoDeliveryGroup[] = sellerIds.map((sellerId) => {
    const sellerLines = lines.filter((line) => line.product.sellerId === sellerId)
    return {
      deliveryGroupId: newId(),
      sellerId,
      groupStatus: 'PENDING',
      productAmount: sellerLines.reduce((sum, line) => sum + line.product.price * line.quantity, 0),
      deliveryFee: DELIVERY_FEE_PER_SELLER,
      items: sellerLines.map((line) =>
        newItem({
          productId: line.product.productId,
          timeDealId: null,
          productName: line.product.name,
          quantity: line.quantity,
          unitPrice: line.product.price,
        }),
      ),
    }
  })
  // 재고 선점: available만 줄이고 total은 결제 확정 때 줄인다.
  lines.forEach((line) => changeStock(state, line.product.productId, 0, -line.quantity))
  const order = newOrder(ctx, userId, 'NORMAL', groups)
  state.orders.push(order)
  return createResponse(order)
}

function createTimeDealOrder(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const timeDealId = requiredStr(ctx.body, 'timeDealId', '타임딜 ID는 필수입니다.')
  const quantity = requiredNum(ctx.body, 'quantity', '주문 수량을 입력해 주세요.')
  readRecipient(ctx.body)
  const deal = findTimeDeal(state, timeDealId)
  updateSaleStatus(deal, ctx.now)
  if (deal.status === 'STOPPED' || deal.status === 'ENDED') {
    conflict('TIME_DEAL_NOT_ACTIVE', '판매가 끝났거나 중단된 타임딜입니다.')
  }
  if (deal.status !== 'ACTIVE' || ctx.now < Date.parse(deal.startAt) || ctx.now >= Date.parse(deal.endAt)) {
    conflict('TIME_DEAL_SALE_PERIOD_INVALID', '아직 판매 기간이 아닌 타임딜입니다. 오픈 알림을 신청해 보세요.')
  }
  if (!Number.isInteger(quantity) || quantity < 1) badRequest('구매 수량은 1개 이상이어야 합니다.', 'TIME_DEAL_INVALID_PURCHASE_QUANTITY')
  const alreadyPurchased = state.orders
    .filter((order) => order.userId === userId && order.orderStatus !== 'ABORTED')
    .flatMap(allItems)
    .filter((item) => item.timeDealId === timeDealId && item.itemStatus !== 'CANCELED')
    .reduce((sum, item) => sum + item.quantity, 0)
  if (alreadyPurchased + quantity > deal.maxPurchaseQuantity) {
    conflict(
      'TIME_DEAL_EXCEEDS_MAX_PURCHASE_QUANTITY',
      `1인당 최대 ${deal.maxPurchaseQuantity}개까지 살 수 있습니다. (이미 ${alreadyPurchased}개 구매)`,
    )
  }
  if (deal.stock.availableQuantity < quantity) {
    conflict('TIME_DEAL_STOCK_INSUFFICIENT', `판매 가능한 재고가 부족합니다. (남은 수량 ${deal.stock.availableQuantity}개)`)
  }
  deal.stock.availableQuantity -= quantity
  deal.stock.reservedQuantity += quantity
  const productAmount = deal.dealPrice * quantity
  const order = newOrder(ctx, userId, 'TIME_DEAL', [
    {
      deliveryGroupId: newId(),
      sellerId: deal.sellerId,
      groupStatus: 'PENDING',
      productAmount,
      deliveryFee: DELIVERY_FEE_PER_SELLER,
      items: [
        newItem({
          productId: deal.productId,
          timeDealId: deal.timeDealId,
          productName: deal.name,
          quantity,
          unitPrice: deal.dealPrice,
        }),
      ],
    },
  ])
  state.orders.push(order)
  return createResponse(order)
}

function listOrders(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const { itemStatus, orderStatus, orderType, startDate, endDate } = ctx.query
  const rows = state.orders
    .filter((order) => order.userId === userId)
    .filter((order) => !orderStatus || order.orderStatus === orderStatus)
    .filter((order) => !orderType || order.orderType === orderType)
    .filter((order) => !startDate || Date.parse(order.orderedAt) >= Date.parse(startDate))
    .filter((order) => !endDate || Date.parse(order.orderedAt) <= Date.parse(endDate))
    .flatMap((order) =>
      order.deliveryGroups.flatMap((group) =>
        group.items.map((item) => ({
          orderItemId: item.orderItemId,
          orderId: order.orderId,
          orderNo: order.orderNo,
          orderType: order.orderType,
          orderStatus: order.orderStatus,
          orderedAt: order.orderedAt,
          paidAt: order.paidAt,
          deliveryGroupId: group.deliveryGroupId,
          sellerId: group.sellerId,
          groupStatus: group.groupStatus,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          itemStatus: item.itemStatus,
        })),
      ),
    )
    .filter((row) => !itemStatus || row.itemStatus === itemStatus)
  return cursorPage(ctx, rows, {
    id: (row) => row.orderItemId,
    sortValue: (row) => Date.parse(row.orderedAt),
    sortBy: 'orderedAt',
  })
}

function cancelOrder(ctx: Ctx, state: DemoState) {
  const auth = requireRole(ctx, 'CUSTOMER', 'SELLER')
  const order = findOrder(state, ctx.params.orderId)
  const ids = ctx.body.orderItemIds
  if (!Array.isArray(ids) || ids.length === 0) return badRequest('취소할 주문상품을 선택해 주세요.')
  const targets = ids.map((id) => {
    for (const group of order.deliveryGroups) {
      const item = group.items.find((candidate) => candidate.orderItemId === String(id))
      if (item) return { group, item }
    }
    return notFound('ORDER_ITEM_NOT_FOUND', '주문상품을 찾을 수 없습니다.')
  })
  const owned =
    auth.role === 'SELLER'
      ? targets.every(({ group }) => group.sellerId === auth.userId)
      : order.userId === auth.userId
  if (!owned) forbidden('본인의 주문만 취소할 수 있습니다.', 'ORDER_ACCESS_DENIED')
  for (const { group, item } of targets) {
    if (group.groupStatus === 'SHIPPED' || group.groupStatus === 'DELIVERED') {
      conflict('ORDER_ALREADY_SHIPPED', '배송이 시작되어 취소할 수 없습니다. 환불로 진행해주세요.')
    }
    if (!isCancelable(item, group)) conflict('INVALID_ORDER_STATUS', '현재 주문 상태에서는 처리할 수 없습니다.')
  }
  const targetIds = new Set(targets.map(({ item }) => item.orderItemId))
  // 그룹에 남는 주문상품이 없으면 그 그룹의 배송비도 함께 돌려준다.
  const fullyCanceledGroups = order.deliveryGroups.filter(
    (group) =>
      group.items.some((item) => targetIds.has(item.orderItemId)) &&
      group.items.filter((item) => item.itemStatus === 'ORDERED').every((item) => targetIds.has(item.orderItemId)),
  )
  const cancelProductAmount = targets.reduce((sum, { item }) => sum + item.unitPrice * item.quantity, 0)
  const cancelDeliveryFee = fullyCanceledGroups.reduce((sum, group) => sum + group.deliveryFee, 0)
  const cancelTotalAmount = cancelProductAmount + cancelDeliveryFee
  const paid = order.orderStatus === 'PAID'
  const canceledAt = nowIso(ctx)
  const cancel = {
    cancelId: newId(),
    cancelReasonCode: str(ctx.body, 'cancelReasonCode') ?? (auth.role === 'SELLER' ? 'SELLER_CANCEL' : 'CUSTOMER_CANCEL'),
    cancelReason: str(ctx.body, 'cancelReason') ?? null,
    canceledByType: auth.role === 'SELLER' ? ('SELLER' as const) : ('CUSTOMER' as const),
    cancelProductAmount,
    cancelDeliveryFee,
    cancelTotalAmount,
    refundRequired: paid,
    canceledAt,
  }
  order.canceledAmount += cancelTotalAmount
  fullyCanceledGroups.forEach((group) => (group.groupStatus = 'CANCELED'))
  targets.forEach(({ item }) => {
    item.itemStatus = 'CANCELED'
    restoreItemStock(state, item, paid)
  })
  order.cancels.push(cancel)
  if (paid && order.payment) {
    order.payment.canceledAmount += cancelTotalAmount
    order.payment.paymentStatus =
      order.payment.canceledAmount >= order.payment.totalAmount ? 'CANCELED' : 'PARTIAL_CANCELED'
  }
  const everythingCanceled = allItems(order).every(
    (item) => item.itemStatus === 'CANCELED' || item.itemStatus === 'REFUNDED',
  )
  if (!paid && everythingCanceled) {
    order.orderStatus = 'ABORTED'
    if (order.payment) order.payment.paymentStatus = 'ABORTED'
  }
  return { ...cancel, orderId: order.orderId, canceledAmount: order.canceledAmount }
}

function confirmOrderItem(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const order = findOrder(state, ctx.params.orderId)
  if (order.userId !== userId) forbidden('본인의 주문만 구매 확정할 수 있습니다.', 'ORDER_ACCESS_DENIED')
  const group = order.deliveryGroups.find((candidate) =>
    candidate.items.some((item) => item.orderItemId === ctx.params.orderItemId),
  )
  const item = group?.items.find((candidate) => candidate.orderItemId === ctx.params.orderItemId)
  if (!group || !item) return notFound('ORDER_ITEM_NOT_FOUND', '주문상품을 찾을 수 없습니다.')
  // 이미 확정된 상품은 처음 확정 시각을 그대로 돌려준다 (멱등)
  if (item.itemStatus !== 'CONFIRMED') {
    if (group.groupStatus !== 'DELIVERED' || item.itemStatus !== 'ORDERED') {
      conflict(
        'ORDER_ITEM_CONFIRMATION_NOT_ALLOWED',
        item.itemStatus === 'REFUND_REQUESTED'
          ? '환불 요청 중인 상품은 구매 확정할 수 없습니다.'
          : '배송 완료된 주문상품만 구매 확정할 수 있습니다.',
      )
    }
    confirmItem(state, group, item, ctx.now)
  }
  return { orderItemId: item.orderItemId, confirmed: true, confirmedAt: item.confirmedAt }
}

// ---------- 결제 ----------

function paymentReady(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const order = findOrder(state, requiredStr(ctx.body, 'orderId', '주문 ID는 필수입니다.'))
  if (order.userId !== userId) forbidden('본인의 주문만 결제할 수 있습니다.', 'ORDER_ACCESS_DENIED')
  if (order.orderStatus !== 'STOCK_RESERVED') conflict('INVALID_ORDER_STATUS', '결제를 준비할 수 없는 주문 상태입니다.')
  if (order.payment && order.payment.paymentStatus !== 'ABORTED') {
    conflict('PAYMENT_ALREADY_EXISTS', '진행 중이거나 완료된 결제가 있습니다.')
  }
  const totalAmount = order.totalProductAmount + order.totalDeliveryFee
  const method = str(ctx.body, 'paymentMethod') === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'TOSS_PAY'
  order.payment = {
    paymentId: order.payment?.paymentId ?? newId(),
    paymentStatus: 'IN_PROGRESS',
    paymentMethod: method,
    totalAmount,
    canceledAmount: 0,
    approvedAt: null,
    receiptUrl: null,
    paymentKey: null,
    idempotencyKey: newId(),
  }
  order.orderStatus = 'PAYMENT_PENDING'
  const items = allItems(order)
  const user = state.users.find((candidate) => candidate.id === userId)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return {
    paymentId: order.payment.paymentId,
    tossOrderId: order.orderNo,
    orderName: items.length > 1 ? `${items[0].productName} 외 ${items.length - 1}건` : items[0].productName,
    // 금액은 클라이언트가 아니라 서버(데모 저장소)가 계산한 값을 내려준다.
    amount: totalAmount,
    customerName: user?.name ?? null,
    successUrl: `${origin}/payments/success`,
    failUrl: `${origin}/payments/fail`,
    expiresAt: order.expiresAt,
    idempotencyKey: order.payment.idempotencyKey,
  }
}

function paymentConfirm(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const paymentKey = requiredStr(ctx.body, 'paymentKey', '결제 키가 없습니다.')
  const tossOrderId = requiredStr(ctx.body, 'tossOrderId', '주문번호가 없습니다.')
  const amount = requiredNum(ctx.body, 'amount', '결제 금액이 없습니다.')
  const order = state.orders.find((candidate) => candidate.orderNo === tossOrderId)
  const payment = order?.payment
  if (!order || !payment) return notFound('PAYMENT_NOT_FOUND', '결제를 찾을 수 없습니다.')
  if (order.userId !== userId) forbidden('본인의 주문만 결제할 수 있습니다.', 'ORDER_ACCESS_DENIED')
  if (payment.totalAmount !== amount) badRequest('결제 금액이 일치하지 않습니다.', 'PAYMENT_AMOUNT_MISMATCH')
  const result = () => ({
    paymentId: payment.paymentId,
    orderId: order.orderId,
    orderNo: order.orderNo,
    paymentStatus: payment.paymentStatus,
    paymentMethod: payment.paymentMethod,
    totalAmount: payment.totalAmount,
    balanceAmount: payment.totalAmount - payment.canceledAmount,
    approvedAt: payment.approvedAt,
    receiptUrl: payment.receiptUrl,
    orderStatus: order.orderStatus,
  })
  // 같은 결제 키로 다시 확인하면 첫 결과를 돌려준다 (새로고침, StrictMode 중복 호출 대비)
  if (payment.paymentStatus === 'DONE' && payment.paymentKey === paymentKey) return result()
  if (payment.paymentStatus !== 'IN_PROGRESS') conflict('INVALID_PAYMENT_STATUS', '현재 결제 상태에서는 처리할 수 없습니다.')
  if (order.orderStatus !== 'PAYMENT_PENDING') conflict('INVALID_ORDER_STATUS', '현재 주문 상태에서는 처리할 수 없습니다.')
  const approvedAt = nowIso(ctx)
  payment.paymentStatus = 'DONE'
  payment.paymentKey = paymentKey
  payment.approvedAt = approvedAt
  order.orderStatus = 'PAID'
  order.paidAt = approvedAt
  // 선점한 재고를 판매로 확정한다.
  for (const item of allItems(order)) {
    if (item.itemStatus !== 'ORDERED') continue
    if (item.timeDealId) {
      const deal = state.timeDeals.find((candidate) => candidate.timeDealId === item.timeDealId)
      if (deal) {
        deal.stock.reservedQuantity = Math.max(0, deal.stock.reservedQuantity - item.quantity)
        deal.stock.soldQuantity += item.quantity
      }
    } else if (item.productId) {
      changeStock(state, item.productId, -item.quantity, 0)
    }
  }
  // 배송 그룹을 배송 준비로 바꾸고 판매자별 배송을 만든다.
  for (const group of order.deliveryGroups) {
    if (group.groupStatus !== 'PENDING') continue
    group.groupStatus = 'PREPARING'
    state.deliveries.push({
      deliveryId: newId(),
      deliveryGroupId: group.deliveryGroupId,
      orderId: order.orderId,
      customerId: order.userId,
      sellerId: group.sellerId,
      status: 'PREPARING',
      trackingNumber: null,
      shippedAt: null,
      deliveredAt: null,
      autoDeliverAt: null,
      createdAt: approvedAt,
    })
  }
  return result()
}

// ---------- 배송 ----------

function findDelivery(state: DemoState, deliveryId: string) {
  const delivery = state.deliveries.find((candidate) => candidate.deliveryId === deliveryId)
  return delivery ?? notFound('DELIVERY_NOT_FOUND', '배송 정보를 찾을 수 없습니다.')
}

function shipDelivery(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  const trackingNumber = str(ctx.body, 'trackingNumber')?.trim()
  if (!trackingNumber || trackingNumber.length > 30) badRequest('운송장 번호를 1~30자로 입력해 주세요.')
  const delivery = findDelivery(state, ctx.params.deliveryId)
  if (delivery.status !== 'PREPARING') {
    conflict('DELIVERY_INVALID_STATUS_TRANSITION', '배송 준비 중인 배송만 발송할 수 있습니다.')
  }
  if (delivery.sellerId !== userId) forbidden('본인 상품의 배송만 처리할 수 있습니다.')
  const order = findOrder(state, delivery.orderId)
  const group = order.deliveryGroups.find((candidate) => candidate.deliveryGroupId === delivery.deliveryGroupId)
  if (!group || !group.items.some((item) => item.itemStatus === 'ORDERED')) {
    conflict('DELIVERY_NO_SHIPPABLE_ITEMS', '배송할 수 있는 주문상품이 없습니다. (모두 취소됨)')
  }
  delivery.status = 'SHIPPED'
  delivery.trackingNumber = trackingNumber!
  delivery.shippedAt = nowIso(ctx)
  // 데모: 발송 20초 뒤 배송 완료로 바뀐다.
  delivery.autoDeliverAt = new Date(ctx.now + AUTO_DELIVER_AFTER_MS).toISOString()
  group!.groupStatus = 'SHIPPED'
  return {
    deliveryId: delivery.deliveryId,
    previousStatus: 'PREPARING',
    status: delivery.status,
    trackingNumber: delivery.trackingNumber,
    shippedAt: delivery.shippedAt,
  }
}

// ---------- 환불 ----------

function findRefund(state: DemoState, refundId: string) {
  const refund = state.refunds.find((candidate) => candidate.refundId === refundId)
  return refund ?? notFound('REFUND_NOT_FOUND', '환불 요청을 찾을 수 없습니다.')
}

function requestRefund(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'CUSTOMER')
  const reason = str(ctx.body, 'reason')?.trim()
  if (!reason) badRequest('환불 사유를 입력해 주세요.')
  if (reason!.length > 500) badRequest('환불 사유는 500자 이하로 입력해 주세요.')
  const { order, group, item } = findItem(state, ctx.params.orderItemId)
  if (order.userId !== userId) forbidden('본인의 주문상품만 환불을 요청할 수 있습니다.', 'REFUND_NOT_ALLOWED')
  if (item.itemStatus !== 'ORDERED' || group.groupStatus !== 'DELIVERED') {
    conflict('REFUND_NOT_ALLOWED', '배송 완료된 주문상품만 환불을 요청할 수 있습니다.')
  }
  const delivery = state.deliveries.find((candidate) => candidate.deliveryGroupId === group.deliveryGroupId)
  const deliveredAt = delivery?.deliveredAt ? Date.parse(delivery.deliveredAt) : null
  if (deliveredAt === null || ctx.now < deliveredAt || ctx.now > deliveredAt + REFUND_WINDOW_MS) {
    conflict('REFUND_NOT_ALLOWED', '배송 완료 후 7일이 지나 환불을 요청할 수 없습니다.')
  }
  if (state.refunds.some((refund) => refund.orderItemId === item.orderItemId && refund.status !== 'CANCELED')) {
    conflict('REFUND_ALREADY_REQUESTED', '이 주문상품에는 이미 환불 요청 이력이 있습니다.')
  }
  item.itemStatus = 'REFUND_REQUESTED'
  const refund: DemoRefund = {
    refundId: newId(),
    orderItemId: item.orderItemId,
    customerId: order.userId,
    sellerId: group.sellerId,
    status: 'REQUESTED',
    // 환불 금액은 상품 금액만 (배송비 제외)
    refundAmount: item.unitPrice * item.quantity,
    reason: reason!,
    rejectionReason: null,
    requestedAt: nowIso(ctx),
    canceledAt: null,
    processedAt: null,
    processedBy: null,
    createdAt: nowIso(ctx),
  }
  state.refunds.push(refund)
  return refundResponse(refund)
}

function approveRefunds(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  const ids = ctx.body.refundIds
  if (!Array.isArray(ids) || ids.length === 0 || new Set(ids).size !== ids.length) {
    return badRequest('승인할 환불을 선택해 주세요.')
  }
  const refunds = ids.map((id) => findRefund(state, String(id)))
  if (refunds.some((refund) => refund.status !== 'REQUESTED')) conflict('REFUND_ALREADY_PROCESSED', '이미 처리된 환불 요청입니다.')
  const found = refunds.map((refund) => findItem(state, refund.orderItemId))
  if (found.some(({ group }) => group.sellerId !== userId)) forbidden('본인 상품의 환불만 처리할 수 있습니다.')
  const orderIds = new Set(found.map(({ order }) => order.orderId))
  if (orderIds.size > 1) badRequest('같은 주문의 환불만 한 번에 승인할 수 있습니다.')
  const order = found[0].order
  const total = refunds.reduce((sum, refund) => sum + refund.refundAmount, 0)
  const processedAt = nowIso(ctx)
  found.forEach(({ item }) => (item.itemStatus = 'REFUNDED'))
  refunds.forEach((refund) => {
    refund.status = 'APPROVED'
    refund.processedAt = processedAt
    refund.processedBy = userId
  })
  order.canceledAmount += total
  if (order.payment) {
    order.payment.canceledAmount += total
    order.payment.paymentStatus =
      order.payment.canceledAmount >= order.payment.totalAmount ? 'CANCELED' : 'PARTIAL_CANCELED'
  }
  return refunds.map(refundResponse)
}

// ---------- 정산 ----------

function completeSettlements(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'ADMIN')
  const ids = ctx.body.settlementIds
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 || new Set(ids).size !== ids.length) {
    return badRequest('정산은 한 번에 1~50건까지, 중복 없이 완료할 수 있습니다.')
  }
  const settledAt = nowIso(ctx)
  return ids.map((rawId) => {
    const settlementId = String(rawId)
    const settlement = state.settlements.find((candidate) => candidate.settlementId === settlementId)
    if (!settlement || settlement.status !== 'PENDING') {
      return { settlementId, orderItemId: null, status: null, settledAt: null, result: 'FAILED' }
    }
    settlement.status = 'COMPLETED'
    settlement.settledAt = settledAt
    settlement.processedBy = userId
    return {
      settlementId,
      orderItemId: settlement.orderItemId,
      status: settlement.status,
      settledAt,
      result: 'SUCCESS',
    }
  })
}

// ---------- 라우트 ----------

export const orderRoutes: Route[] = [
  route('POST', '/api/v1/orders', createOrder),
  route('POST', '/api/v1/orders/time-deals', createTimeDealOrder),
  route('GET', '/api/v1/orders', listOrders),
  route('GET', '/api/v1/orders/:orderId', (ctx, state) => {
    const auth = requireRole(ctx, 'CUSTOMER', 'ADMIN')
    const order = auth.role === 'ADMIN' ? findOrder(state, ctx.params.orderId) : findMyOrder(ctx, state, auth.userId)
    return detailResponse(order)
  }),
  route('POST', '/api/v1/orders/:orderId/cancel', cancelOrder),
  route('PATCH', '/api/v1/orders/:orderId/items/:orderItemId/confirm', confirmOrderItem),

  route('POST', '/api/v1/payments/ready', paymentReady),
  route('POST', '/api/v1/payments/confirm', paymentConfirm),

  route('GET', '/api/v1/deliveries', (ctx, state) => {
    const auth = requireRole(ctx, 'CUSTOMER', 'SELLER')
    const { orderId, status } = ctx.query
    const deliveries = state.deliveries.filter(
      (delivery) =>
        (auth.role === 'CUSTOMER' ? delivery.customerId : delivery.sellerId) === auth.userId &&
        (!orderId || delivery.orderId === orderId) &&
        (!status || delivery.status === status),
    )
    const page = cursorPage(ctx, deliveries, {
      id: (delivery) => delivery.deliveryId,
      sortValue: (delivery) => Date.parse(delivery.createdAt),
    })
    return { ...page, content: page.content.map(deliveryResponse) }
  }),
  route('GET', '/api/v1/deliveries/:deliveryId', (ctx, state) => {
    const auth = requireRole(ctx, 'CUSTOMER', 'SELLER', 'ADMIN')
    const delivery = findDelivery(state, ctx.params.deliveryId)
    const owner = auth.role === 'CUSTOMER' ? delivery.customerId : auth.role === 'SELLER' ? delivery.sellerId : auth.userId
    if (owner !== auth.userId) forbidden()
    return deliveryResponse(delivery)
  }),
  route('PATCH', '/api/v1/deliveries/:deliveryId/ship', shipDelivery),
  route('GET', '/api/v1/admin/deliveries', (ctx, state) => {
    requireRole(ctx, 'ADMIN')
    const { customerId, sellerId, orderId, status } = ctx.query
    const deliveries = byCreatedDesc(state.deliveries).filter(
      (delivery) =>
        (!customerId || delivery.customerId === customerId) &&
        (!sellerId || delivery.sellerId === sellerId) &&
        (!orderId || delivery.orderId === orderId) &&
        (!status || delivery.status === status),
    )
    return offsetPage(ctx, deliveries.map(adminDeliveryResponse))
  }),

  route('POST', '/api/v1/order-items/:orderItemId/refunds', requestRefund),
  route('GET', '/api/v1/refunds', (ctx, state) => {
    const auth = requireRole(ctx, 'CUSTOMER', 'SELLER')
    const status = ctx.query.status
    const refunds = state.refunds.filter(
      (refund) =>
        (auth.role === 'CUSTOMER' ? refund.customerId : refund.sellerId) === auth.userId &&
        (!status || refund.status === status),
    )
    const page = cursorPage(ctx, refunds, {
      id: (refund) => refund.refundId,
      sortValue: (refund) => Date.parse(refund.createdAt),
    })
    return { ...page, content: page.content.map(refundResponse) }
  }),
  route('PATCH', '/api/v1/refunds/approve', approveRefunds),
  route('GET', '/api/v1/refunds/:refundId', (ctx, state) => {
    const auth = requireRole(ctx, 'CUSTOMER', 'SELLER')
    const refund = findRefund(state, ctx.params.refundId)
    const owner = auth.role === 'CUSTOMER' ? refund.customerId : refund.sellerId
    if (owner !== auth.userId) forbidden()
    return refundResponse(refund)
  }),
  route('PATCH', '/api/v1/refunds/:refundId/cancel', (ctx, state) => {
    const { userId } = requireRole(ctx, 'CUSTOMER')
    const refund = findRefund(state, ctx.params.refundId)
    if (refund.customerId !== userId || refund.status !== 'REQUESTED') {
      conflict('REFUND_CANCEL_NOT_ALLOWED', '요청 중(REQUESTED)인 본인 환불만 취소할 수 있습니다.')
    }
    findItem(state, refund.orderItemId).item.itemStatus = 'ORDERED'
    refund.status = 'CANCELED'
    refund.canceledAt = nowIso(ctx)
    return refundResponse(refund)
  }),
  route('PATCH', '/api/v1/refunds/:refundId/reject', (ctx, state) => {
    const { userId } = requireRole(ctx, 'SELLER')
    const rejectionReason = str(ctx.body, 'rejectionReason')?.trim()
    if (!rejectionReason || rejectionReason.length > 500) badRequest('거절 사유를 1~500자로 입력해 주세요.')
    const refund = findRefund(state, ctx.params.refundId)
    const { item, group } = findItem(state, refund.orderItemId)
    if (group.sellerId !== userId) forbidden('본인 상품의 환불만 처리할 수 있습니다.')
    if (refund.status !== 'REQUESTED') conflict('REFUND_ALREADY_PROCESSED', '이미 처리된 환불 요청입니다.')
    item.itemStatus = 'ORDERED'
    refund.status = 'REJECTED'
    refund.rejectionReason = rejectionReason!
    refund.processedAt = nowIso(ctx)
    refund.processedBy = userId
    return refundResponse(refund)
  }),
  route('GET', '/api/v1/admin/refunds', (ctx, state) => {
    requireRole(ctx, 'ADMIN')
    const status = ctx.query.status
    const refunds = byCreatedDesc(state.refunds).filter((refund) => !status || refund.status === status)
    return offsetPage(ctx, refunds.map(adminRefundResponse))
  }),

  route('GET', '/api/v1/settlements', (ctx, state) => {
    const { userId } = requireRole(ctx, 'SELLER')
    const status = ctx.query.status || 'PENDING'
    const settlements = state.settlements.filter(
      (settlement) => settlement.sellerId === userId && settlement.status === status,
    )
    const page = cursorPage(ctx, settlements, {
      id: (settlement) => settlement.settlementId,
      sortValue: (settlement) => Date.parse(settlement.createdAt),
    })
    return { ...page, content: page.content.map(sellerSettlementResponse) }
  }),
  route('GET', '/api/v1/admin/settlements', (ctx, state) => {
    requireRole(ctx, 'ADMIN')
    const status = ctx.query.status || 'PENDING'
    const sellerId = ctx.query.sellerId
    const settlements = byCreatedDesc(state.settlements).filter(
      (settlement) => settlement.status === status && (!sellerId || settlement.sellerId === sellerId),
    )
    return offsetPage(ctx, settlements.map(adminSettlementResponse))
  }),
  route('PATCH', '/api/v1/settlements/complete', completeSettlements),
]
