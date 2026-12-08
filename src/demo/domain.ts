import { conflict, newId, notFound } from './http'
import { formatKst } from './seed'
import type {
  DemoDeliveryGroup,
  DemoOrder,
  DemoOrderItem,
  DemoProduct,
  DemoState,
  DemoStock,
  DemoTimeDeal,
} from './types'

const OPENING_SOON_MS = 10 * 60_000
const AUTO_CONFIRM_MS = 7 * 24 * 60 * 60_000

// ---------- 상품, 재고 ----------

export function findProduct(state: DemoState, productId: string): DemoProduct {
  const product = state.products.find((item) => item.productId === productId && item.status !== 'DELETED')
  return product ?? notFound('PRODUCT_NOT_FOUND', '상품을 찾을 수 없습니다.')
}

export function findStock(state: DemoState, productId: string): DemoStock {
  const stock = state.stocks.find((item) => item.productId === productId && !item.deleted)
  return stock ?? notFound('PRODUCT_STOCK_NOT_FOUND', '재고 정보가 없습니다.')
}

/** ProductStock.refreshStatus: total 0 이하 SOLD_OUT, available이 기준 이하면 LOW_STOCK */
export function refreshStock(stock: DemoStock) {
  if (stock.totalQuantity <= 0) stock.status = 'SOLD_OUT'
  else if (stock.availableQuantity <= stock.lowStockThreshold) stock.status = 'LOW_STOCK'
  else stock.status = 'AVAILABLE'
}

/** 재고 상태 변화에 맞춰 상품 상태를 맞춘다 (품절 알림, 재입고 알림 처리 흉내) */
export function syncProductWithStock(state: DemoState, stock: DemoStock, previous: DemoStock['status']) {
  const product = state.products.find((item) => item.productId === stock.productId)
  if (!product) return
  if (stock.status === 'SOLD_OUT' && product.status === 'ON_SALE') product.status = 'SOLD_OUT'
  else if (previous === 'SOLD_OUT' && stock.status !== 'SOLD_OUT' && product.status === 'SOLD_OUT') {
    product.status = 'ON_SALE'
  }
}

export function changeStock(state: DemoState, productId: string, totalDelta: number, availableDelta: number) {
  const stock = state.stocks.find((item) => item.productId === productId && !item.deleted)
  if (!stock) return
  const previous = stock.status
  stock.totalQuantity += totalDelta
  stock.availableQuantity += availableDelta
  refreshStock(stock)
  syncProductWithStock(state, stock, previous)
}

// ---------- 타임딜 ----------

export function findTimeDeal(state: DemoState, timeDealId: string): DemoTimeDeal {
  const deal = state.timeDeals.find((item) => item.timeDealId === timeDealId)
  if (!deal) return notFound('TIME_DEAL_NOT_FOUND', '타임딜을 찾을 수 없습니다.')
  if (deal.deleted) return conflict('TIME_DEAL_DELETED', '삭제된 타임딜입니다.')
  return deal
}

export function dealPrice(originalPrice: number, discountRate: number) {
  return Math.floor(originalPrice - (originalPrice * discountRate) / 100)
}

/** TimeDeal.updateSaleStatus: 종료 시각이 지나면 ENDED, 시작 시각이 지나면 ACTIVE */
export function updateSaleStatus(deal: DemoTimeDeal, now: number) {
  if (deal.deleted || deal.status === 'ENDED' || deal.status === 'STOPPED') return
  if (now >= Date.parse(deal.endAt)) deal.status = 'ENDED'
  else if (deal.status === 'SCHEDULED' && now >= Date.parse(deal.startAt)) deal.status = 'ACTIVE'
}

// ---------- 주문 ----------

export function allItems(order: DemoOrder) {
  return order.deliveryGroups.flatMap((group) => group.items)
}

export function findItem(state: DemoState, orderItemId: string) {
  for (const order of state.orders) {
    for (const group of order.deliveryGroups) {
      const item = group.items.find((candidate) => candidate.orderItemId === orderItemId)
      if (item) return { order, group, item }
    }
  }
  return notFound('ORDER_ITEM_NOT_FOUND', '주문상품을 찾을 수 없습니다.')
}

export function isCancelable(item: DemoOrderItem, group: DemoDeliveryGroup) {
  return item.itemStatus === 'ORDERED' && (group.groupStatus === 'PENDING' || group.groupStatus === 'PREPARING')
}

export function isRefundable(item: DemoOrderItem, group: DemoDeliveryGroup) {
  return item.itemStatus === 'ORDERED' && (group.groupStatus === 'SHIPPED' || group.groupStatus === 'DELIVERED')
}

/** 구매확정과 정산 생성을 함께 처리한다 (배송비, 수수료 제외 상품 금액만 정산) */
export function confirmItem(state: DemoState, group: DemoDeliveryGroup, item: DemoOrderItem, confirmedAtMs: number) {
  const confirmedAt = new Date(confirmedAtMs).toISOString()
  item.itemStatus = 'CONFIRMED'
  item.confirmedAt = confirmedAt
  const salesAmount = item.unitPrice * item.quantity
  state.settlements.push({
    settlementId: newId(),
    sellerId: group.sellerId,
    orderItemId: item.orderItemId,
    salesAmount,
    settlementAmount: salesAmount,
    status: 'PENDING',
    eligibleAt: confirmedAt,
    settledAt: null,
    processedBy: null,
    createdAt: confirmedAt,
  })
}

/** 주문 재고를 되돌린다. paid면 확정된 판매분을, 아니면 선점분을 되돌린다. */
export function restoreItemStock(state: DemoState, item: DemoOrderItem, paid: boolean) {
  if (item.timeDealId) {
    const deal = state.timeDeals.find((candidate) => candidate.timeDealId === item.timeDealId)
    if (!deal) return
    if (paid) deal.stock.soldQuantity = Math.max(0, deal.stock.soldQuantity - item.quantity)
    else deal.stock.reservedQuantity = Math.max(0, deal.stock.reservedQuantity - item.quantity)
    deal.stock.availableQuantity += item.quantity
    return
  }
  if (!item.productId) return
  if (paid) changeStock(state, item.productId, item.quantity, item.quantity)
  else changeStock(state, item.productId, 0, item.quantity)
}

// ---------- 시간 경과 처리 (백엔드 스케줄러를 요청 때마다 흉내) ----------

export function advanceTime(state: DemoState, now: number) {
  // 1. 타임딜 상태 전이
  state.timeDeals.forEach((deal) => updateSaleStatus(deal, now))

  // 2. 오픈 10분 전 알림 (구독한 구매자에게 한 번만)
  for (const deal of state.timeDeals) {
    if (deal.deleted || deal.status !== 'SCHEDULED') continue
    const startAt = Date.parse(deal.startAt)
    if (startAt - now > OPENING_SOON_MS) continue
    const subscribers = state.subscriptions.filter(
      (subscription) => subscription.timeDealId === deal.timeDealId && subscription.subscribed,
    )
    for (const subscriber of subscribers) {
      const exists = state.notifications.some(
        (notification) =>
          notification.userId === subscriber.userId && notification.referenceId === deal.timeDealId,
      )
      if (exists) continue
      state.notifications.push({
        notificationId: newId(),
        userId: subscriber.userId,
        type: 'TIME_DEAL_OPENING_SOON',
        title: '타임딜 오픈 임박',
        content: `${deal.name} 타임딜이 ${formatKst(startAt)}에 시작됩니다.`,
        referenceType: 'TIME_DEAL',
        referenceId: deal.timeDealId,
        read: false,
        readAt: null,
        createdAt: new Date(Math.max(startAt - OPENING_SOON_MS, now - 1000)).toISOString(),
      })
    }
  }

  // 3. 데모에서 발송한 배송은 일정 시간 뒤 배송 완료
  for (const delivery of state.deliveries) {
    if (delivery.status !== 'SHIPPED' || !delivery.autoDeliverAt) continue
    if (Date.parse(delivery.autoDeliverAt) > now) continue
    delivery.status = 'DELIVERED'
    delivery.deliveredAt = delivery.autoDeliverAt
    const order = state.orders.find((candidate) => candidate.orderId === delivery.orderId)
    const group = order?.deliveryGroups.find((candidate) => candidate.deliveryGroupId === delivery.deliveryGroupId)
    if (group && group.groupStatus === 'SHIPPED') group.groupStatus = 'DELIVERED'
  }

  // 4. 배송 완료 7일 뒤 자동 구매확정
  for (const delivery of state.deliveries) {
    if (delivery.status !== 'DELIVERED' || !delivery.deliveredAt) continue
    const deliveredAt = Date.parse(delivery.deliveredAt)
    if (now - deliveredAt < AUTO_CONFIRM_MS) continue
    const order = state.orders.find((candidate) => candidate.orderId === delivery.orderId)
    const group = order?.deliveryGroups.find((candidate) => candidate.deliveryGroupId === delivery.deliveryGroupId)
    if (!group) continue
    group.items
      .filter((item) => item.itemStatus === 'ORDERED')
      .forEach((item) => confirmItem(state, group, item, deliveredAt + AUTO_CONFIRM_MS))
  }

  // 5. 결제하지 않은 주문은 만료 시각이 지나면 중단하고 선점 재고를 되돌린다.
  for (const order of state.orders) {
    if (order.orderStatus !== 'STOCK_RESERVED' && order.orderStatus !== 'PAYMENT_PENDING') continue
    if (Date.parse(order.expiresAt) > now) continue
    order.orderStatus = 'ABORTED'
    if (order.payment) order.payment.paymentStatus = 'ABORTED'
    allItems(order)
      .filter((item) => item.itemStatus === 'ORDERED')
      .forEach((item) => restoreItemStock(state, item, false))
  }
}
