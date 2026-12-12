import type {
  DemoDelivery,
  DemoNotification,
  DemoOrder,
  DemoProduct,
  DemoRefund,
  DemoSettlement,
  DemoState,
  DemoStock,
  DemoTimeDeal,
  ProductCategory,
  AppearanceType,
  ProductStatus,
  SaleUnit,
  StockStatus,
} from './types'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** 시드 데이터용 고정 UUID. 역할 전환 토큰이 리셋 뒤에도 같은 사용자를 가리키도록 고정한다. */
function fixedId(group: number, n: number) {
  return `d0000000-0000-4000-8000-${String(group * 1000 + n).padStart(12, '0')}`
}

export const DEMO_IDS = {
  customer: fixedId(1, 1),
  seller: fixedId(2, 1),
  pendingSellerA: fixedId(2, 2),
  pendingSellerB: fixedId(2, 3),
  admin: fixedId(3, 1),
} as const

export const DEMO_PROFILES = {
  customer: { username: 'demo_buyer', name: '김파릇' },
  seller: { loginId: 'demo_seller', companyName: '파릇농장' },
  admin: { username: 'demo_admin', name: '파릇 운영자' },
} as const

type ProductSeed = {
  n: number
  name: string
  category: ProductCategory
  appearanceType: AppearanceType
  price: number
  origin: string
  description: string
  saleUnit: SaleUnit
  unitQuantity: number
  harvestDaysAgo: number
  status: ProductStatus
  total: number
  threshold: number
}

// 데모 사진은 Unsplash 이미지(Unsplash 라이선스, 상업적 사용 가능)를 주소로만 연결한다.
const photo = (id: string) => `https://images.unsplash.com/photo-${id}?w=800&h=600&fit=crop&auto=format&q=75`

const PRODUCT_PHOTOS: Record<number, string> = {
  1: photo('1560806887-1e4cd0b6cbd6'),
  2: photo('1611329646571-689ddf8bfee9'),
  3: photo('1633380110125-f6e685676160'),
  4: photo('1618512496248-a07fe83aa8cb'),
  5: photo('1586201375761-83865001e31c'),
  6: photo('1649251037566-6881b4956615'),
  7: photo('1563565375-f3fdfdbefa83'),
  8: photo('1628237117116-3afb22d021f2'),
}

const TIME_DEAL_PHOTOS: Record<number, string> = {
  1: PRODUCT_PHOTOS[1],
  2: photo('1632576883732-f131be0be48a'),
  3: photo('1730815048561-45df6f7f331d'),
  4: photo('1524593166156-312f362cada0'),
  5: photo('1631148601579-9e20bf28ab59'),
  6: photo('1540148426945-6cf22a6b2383'),
}

const PRODUCT_SEEDS: ProductSeed[] = [
  { n: 1, name: '못난이 사과 5kg', category: 'FRUIT', appearanceType: 'UGLY', price: 19900, origin: '경북 청송', description: '모양은 조금 울퉁불퉁하지만 당도 14brix 이상만 골랐어요. 주스나 잼용으로도 좋아요.', saleUnit: 'KG', unitQuantity: 5, harvestDaysAgo: 3, status: 'ON_SALE', total: 40, threshold: 5 },
  { n: 2, name: '제주 감귤 3kg', category: 'FRUIT', appearanceType: 'NORMAL', price: 15900, origin: '제주 서귀포', description: '노지에서 자란 새콤달콤한 감귤. 수확 후 바로 보내드려요.', saleUnit: 'KG', unitQuantity: 3, harvestDaysAgo: 2, status: 'ON_SALE', total: 4, threshold: 5 },
  { n: 3, name: '유기농 흙당근 2kg', category: 'VEGETABLE', appearanceType: 'UGLY', price: 8900, origin: '제주 구좌', description: '흙이 묻은 채로 보내 신선도가 오래가요. 크기가 제각각인 못난이 상품이에요.', saleUnit: 'KG', unitQuantity: 2, harvestDaysAgo: 4, status: 'ON_SALE', total: 60, threshold: 10 },
  { n: 4, name: '무안 햇양파 3kg', category: 'VEGETABLE', appearanceType: 'NORMAL', price: 7900, origin: '전남 무안', description: '아삭하고 단맛이 강한 햇양파예요.', saleUnit: 'KG', unitQuantity: 3, harvestDaysAgo: 5, status: 'ON_SALE', total: 80, threshold: 10 },
  { n: 5, name: '김제 신동진 쌀 10kg', category: 'GRAIN', appearanceType: 'NORMAL', price: 32900, origin: '전북 김제', description: '올해 도정한 신동진 품종. 밥알이 크고 찰져요.', saleUnit: 'KG', unitQuantity: 10, harvestDaysAgo: 20, status: 'ON_SALE', total: 25, threshold: 5 },
  { n: 6, name: '강원 찰옥수수 10입', category: 'GRAIN', appearanceType: 'NORMAL', price: 13900, origin: '강원 홍천', description: '쫀득한 찰옥수수. 이번 수확분은 모두 판매됐어요.', saleUnit: 'EA', unitQuantity: 10, harvestDaysAgo: 6, status: 'SOLD_OUT', total: 0, threshold: 5 },
  { n: 7, name: '못난이 파프리카 1kg', category: 'VEGETABLE', appearanceType: 'UGLY', price: 9900, origin: '경남 진주', description: '색과 모양이 고르지 않은 파프리카 모음. 판매를 잠시 멈춘 상품이에요.', saleUnit: 'KG', unitQuantity: 1, harvestDaysAgo: 3, status: 'SUSPENDED', total: 30, threshold: 5 },
  { n: 8, name: '장흥 표고버섯 500g', category: 'ETC', appearanceType: 'NORMAL', price: 12900, origin: '전남 장흥', description: '참나무 원목에서 키운 표고버섯. 아직 판매 전(임시저장) 상품이에요.', saleUnit: 'G', unitQuantity: 500, harvestDaysAgo: 1, status: 'DRAFT', total: 20, threshold: 3 },
]

export const productId = (n: number) => fixedId(10, n)
const stockId = (n: number) => fixedId(11, n)
const timeDealId = (n: number) => fixedId(20, n)

function stockStatus(total: number, available: number, threshold: number): StockStatus {
  if (total <= 0) return 'SOLD_OUT'
  if (available <= threshold) return 'LOW_STOCK'
  return 'AVAILABLE'
}

function dateOnly(ms: number) {
  return new Date(ms + 9 * HOUR).toISOString().slice(0, 10)
}

export function createSeed(nowMs: number = Date.now()): DemoState {
  const iso = (offset: number) => new Date(nowMs + offset).toISOString()
  const sellerId = DEMO_IDS.seller
  const customerId = DEMO_IDS.customer

  const products: DemoProduct[] = PRODUCT_SEEDS.map((seed) => ({
    productId: productId(seed.n),
    sellerId,
    category: seed.category,
    name: seed.name,
    description: seed.description,
    price: seed.price,
    appearanceType: seed.appearanceType,
    origin: seed.origin,
    harvestDate: dateOnly(nowMs - seed.harvestDaysAgo * DAY),
    saleUnit: seed.saleUnit,
    unitQuantity: seed.unitQuantity,
    status: seed.status,
    imageUrl: PRODUCT_PHOTOS[seed.n] ?? null,
    createdAt: iso(-30 * DAY + seed.n * HOUR),
  }))

  const stocks: DemoStock[] = PRODUCT_SEEDS.map((seed) => {
    // 감귤(2)은 결제 대기 주문이 없으니 available = total. LOW_STOCK 예시.
    const available = seed.total
    return {
      stockId: stockId(seed.n),
      productId: productId(seed.n),
      totalQuantity: seed.total,
      availableQuantity: available,
      lowStockThreshold: seed.threshold,
      status: stockStatus(seed.total, available, seed.threshold),
      deleted: false,
      createdAt: iso(-30 * DAY + seed.n * HOUR),
    }
  })

  const deal = (
    n: number,
    input: Omit<DemoTimeDeal, 'timeDealId' | 'sellerId' | 'dealPrice' | 'deleted' | 'createdAt' | 'updatedAt' | 'imageUrl'>,
  ): DemoTimeDeal => ({
    ...input,
    timeDealId: timeDealId(n),
    sellerId,
    imageUrl: TIME_DEAL_PHOTOS[n] ?? null,
    dealPrice: Math.floor(input.originalPrice - (input.originalPrice * input.discountRate) / 100),
    deleted: false,
    createdAt: iso(-3 * DAY + n * HOUR),
    updatedAt: iso(-3 * DAY + n * HOUR),
  })

  const timeDeals: DemoTimeDeal[] = [
    deal(1, {
      productId: productId(1),
      name: '못난이 사과 5kg',
      description: '오늘만 30% 할인. 일반 상품 재고 30개를 타임딜로 옮겨 진행 중이에요.',
      productGrade: 'UGLY',
      origin: '경북 청송',
      harvestedDate: dateOnly(nowMs - 3 * DAY),
      originalPrice: 19900,
      discountRate: 30,
      startAt: iso(-1 * HOUR),
      endAt: iso(2 * HOUR),
      maxPurchaseQuantity: 3,
      status: 'ACTIVE',
      stock: { availableQuantity: 17, reservedQuantity: 0, soldQuantity: 13, lowStockThreshold: 5 },
    }),
    deal(2, {
      productId: null,
      name: '샤인머스캣 2kg',
      description: '30분 뒤 오픈하는 타임딜. 알림을 신청하면 오픈 10분 전에 알려드려요.',
      productGrade: 'NORMAL',
      origin: '경북 김천',
      harvestedDate: dateOnly(nowMs - 1 * DAY),
      originalPrice: 29900,
      discountRate: 25,
      startAt: iso(30 * MIN),
      endAt: iso(3 * HOUR + 30 * MIN),
      maxPurchaseQuantity: 2,
      status: 'SCHEDULED',
      stock: { availableQuantity: 30, reservedQuantity: 0, soldQuantity: 0, lowStockThreshold: 5 },
    }),
    deal(3, {
      productId: null,
      name: '해남 꿀고구마 3kg',
      description: '어제 마감된 타임딜이에요.',
      productGrade: 'UGLY',
      origin: '전남 해남',
      harvestedDate: dateOnly(nowMs - 10 * DAY),
      originalPrice: 16900,
      discountRate: 40,
      startAt: iso(-1 * DAY - 3 * HOUR),
      endAt: iso(-1 * DAY),
      maxPurchaseQuantity: 2,
      status: 'ENDED',
      stock: { availableQuantity: 0, reservedQuantity: 0, soldQuantity: 50, lowStockThreshold: 5 },
    }),
    // 4~6: 마감 시각이 서로 다른 진행 중 타임딜
    deal(4, {
      productId: null,
      name: '못난이 방울토마토 2kg',
      description: '크기가 고르지 않은 방울토마토. 곧 마감되는 타임딜이에요.',
      productGrade: 'UGLY',
      origin: '충남 부여',
      harvestedDate: dateOnly(nowMs - 2 * DAY),
      originalPrice: 14900,
      discountRate: 35,
      startAt: iso(-2 * HOUR),
      endAt: iso(50 * MIN),
      maxPurchaseQuantity: 2,
      status: 'ACTIVE',
      stock: { availableQuantity: 4, reservedQuantity: 0, soldQuantity: 36, lowStockThreshold: 5 },
    }),
    deal(5, {
      productId: null,
      name: '제주 한라봉 3kg',
      description: '껍질에 흠이 조금 있지만 당도는 그대로인 한라봉이에요.',
      productGrade: 'UGLY',
      origin: '제주 서귀포',
      harvestedDate: dateOnly(nowMs - 4 * DAY),
      originalPrice: 24900,
      discountRate: 20,
      startAt: iso(-30 * MIN),
      endAt: iso(5 * HOUR),
      maxPurchaseQuantity: 2,
      status: 'ACTIVE',
      stock: { availableQuantity: 22, reservedQuantity: 0, soldQuantity: 8, lowStockThreshold: 5 },
    }),
    deal(6, {
      productId: null,
      name: '의성 햇마늘 1kg',
      description: '올해 수확한 햇마늘을 하루 동안 할인해요.',
      productGrade: 'NORMAL',
      origin: '경북 의성',
      harvestedDate: dateOnly(nowMs - 7 * DAY),
      originalPrice: 12900,
      discountRate: 15,
      startAt: iso(-3 * HOUR),
      endAt: iso(1 * DAY),
      maxPurchaseQuantity: 3,
      status: 'ACTIVE',
      stock: { availableQuantity: 45, reservedQuantity: 0, soldQuantity: 5, lowStockThreshold: 5 },
    }),
  ]

  const recipient = {
    recipientName: '김파릇',
    recipientPhone: '010-1234-5678',
    zipCode: '06236',
    addressBase: '서울 강남구 테헤란로 123',
    addressDetail: '파릇빌딩 5층',
    deliveryRequest: '문 앞에 놓아주세요',
  }

  const orders: DemoOrder[] = []
  const deliveries: DemoDelivery[] = []
  const refunds: DemoRefund[] = []
  const settlements: DemoSettlement[] = []

  type OrderSpec = {
    n: number
    orderType?: 'NORMAL' | 'TIME_DEAL'
    productN: number
    dealN?: number
    quantity: number
    unitPrice: number
    orderedAgo: number
    groupStatus: 'PREPARING' | 'SHIPPED' | 'DELIVERED'
    itemStatus: 'ORDERED' | 'REFUND_REQUESTED' | 'CONFIRMED'
    shippedAgo?: number
    deliveredAgo?: number
    confirmedAgo?: number
    trackingNumber?: string
  }

  const addOrder = (spec: OrderSpec) => {
    const orderId = fixedId(30, spec.n)
    const groupId = fixedId(31, spec.n)
    const itemId = fixedId(32, spec.n)
    const productAmount = spec.unitPrice * spec.quantity
    const deliveryFee = 3000
    const orderedAt = nowMs - spec.orderedAgo
    const paidAt = orderedAt + 2 * MIN
    const product = PRODUCT_SEEDS.find((seed) => seed.n === spec.productN)!
    const productName = spec.dealN ? timeDeals[spec.dealN - 1].name : product.name
    const confirmedAt = spec.confirmedAgo !== undefined ? iso(-spec.confirmedAgo) : null
    const datePart = dateOnly(orderedAt).replace(/-/g, '')
    orders.push({
      orderId,
      orderNo: `ORD-${datePart}-DEMO000${spec.n}`,
      userId: customerId,
      orderType: spec.orderType ?? 'NORMAL',
      orderStatus: 'PAID',
      totalProductAmount: productAmount,
      totalDeliveryFee: deliveryFee,
      canceledAmount: 0,
      expiresAt: new Date(orderedAt + DAY).toISOString(),
      orderedAt: new Date(orderedAt).toISOString(),
      paidAt: new Date(paidAt).toISOString(),
      recipient,
      payment: {
        paymentId: fixedId(33, spec.n),
        paymentStatus: 'DONE',
        paymentMethod: 'TOSS_PAY',
        totalAmount: productAmount + deliveryFee,
        canceledAmount: 0,
        approvedAt: new Date(paidAt).toISOString(),
        receiptUrl: null,
        paymentKey: `demo_payment_${spec.n}`,
        idempotencyKey: fixedId(34, spec.n),
      },
      cancels: [],
      deliveryGroups: [
        {
          deliveryGroupId: groupId,
          sellerId,
          groupStatus: spec.groupStatus,
          productAmount,
          deliveryFee,
          items: [
            {
              orderItemId: itemId,
              productId: productId(spec.productN),
              timeDealId: spec.dealN ? timeDealId(spec.dealN) : null,
              productName,
              quantity: spec.quantity,
              unitPrice: spec.unitPrice,
              itemStatus: spec.itemStatus,
              confirmedAt,
            },
          ],
        },
      ],
    })
    deliveries.push({
      deliveryId: fixedId(35, spec.n),
      deliveryGroupId: groupId,
      orderId,
      customerId,
      sellerId,
      status: spec.groupStatus,
      trackingNumber: spec.trackingNumber ?? null,
      shippedAt: spec.shippedAgo !== undefined ? iso(-spec.shippedAgo) : null,
      deliveredAt: spec.deliveredAgo !== undefined ? iso(-spec.deliveredAgo) : null,
      autoDeliverAt: null,
      createdAt: new Date(paidAt).toISOString(),
    })
    return { itemId, productAmount, confirmedAt }
  }

  // 1. 배송 준비 중 (구매자 취소 가능, 판매자 발송 가능)
  addOrder({ n: 1, productN: 4, quantity: 2, unitPrice: 7900, orderedAgo: 1 * HOUR, groupStatus: 'PREPARING', itemStatus: 'ORDERED' })
  // 2. 타임딜 주문, 배송 준비 중
  addOrder({ n: 2, orderType: 'TIME_DEAL', productN: 1, dealN: 1, quantity: 1, unitPrice: 13930, orderedAgo: 40 * MIN, groupStatus: 'PREPARING', itemStatus: 'ORDERED' })
  // 3. 배송 중 (취소 불가, 환불은 배송 완료 후)
  addOrder({ n: 3, productN: 3, quantity: 1, unitPrice: 8900, orderedAgo: 2 * DAY, groupStatus: 'SHIPPED', itemStatus: 'ORDERED', shippedAgo: 1 * DAY, trackingNumber: '6012-3456-7890' })
  // 4. 배송 완료 2일 전 (환불 요청, 구매 확정 가능)
  addOrder({ n: 4, productN: 2, quantity: 1, unitPrice: 15900, orderedAgo: 4 * DAY, groupStatus: 'DELIVERED', itemStatus: 'ORDERED', shippedAgo: 3 * DAY, deliveredAgo: 2 * DAY, trackingNumber: '6012-1111-2222' })
  // 5. 환불 요청됨 (판매자 승인/거절 대상)
  const refundOrder = addOrder({ n: 5, productN: 1, quantity: 2, unitPrice: 19900, orderedAgo: 3 * DAY, groupStatus: 'DELIVERED', itemStatus: 'REFUND_REQUESTED', shippedAgo: 2 * DAY, deliveredAgo: 1 * DAY, trackingNumber: '6012-3333-4444' })
  // 6. 구매 확정, 정산 완료
  const completed = addOrder({ n: 6, productN: 5, quantity: 1, unitPrice: 32900, orderedAgo: 13 * DAY, groupStatus: 'DELIVERED', itemStatus: 'CONFIRMED', shippedAgo: 12 * DAY, deliveredAgo: 10 * DAY, confirmedAgo: 8 * DAY, trackingNumber: '6012-5555-6666' })
  // 7. 구매 확정, 정산 대기 (관리자가 정산 완료 처리)
  const pending = addOrder({ n: 7, productN: 3, quantity: 3, unitPrice: 8900, orderedAgo: 6 * DAY, groupStatus: 'DELIVERED', itemStatus: 'CONFIRMED', shippedAgo: 5 * DAY, deliveredAgo: 4 * DAY, confirmedAgo: 1 * DAY, trackingNumber: '6012-7777-8888' })

  refunds.push({
    refundId: fixedId(40, 1),
    orderItemId: refundOrder.itemId,
    customerId,
    sellerId,
    status: 'REQUESTED',
    refundAmount: refundOrder.productAmount,
    reason: '사과 몇 개가 물러서 도착했어요.',
    rejectionReason: null,
    requestedAt: iso(-6 * HOUR),
    canceledAt: null,
    processedAt: null,
    processedBy: null,
    createdAt: iso(-6 * HOUR),
  })

  settlements.push(
    {
      settlementId: fixedId(50, 1),
      sellerId,
      orderItemId: completed.itemId,
      salesAmount: completed.productAmount,
      settlementAmount: completed.productAmount,
      status: 'COMPLETED',
      eligibleAt: completed.confirmedAt!,
      settledAt: iso(-5 * DAY),
      processedBy: DEMO_IDS.admin,
      createdAt: completed.confirmedAt!,
    },
    {
      settlementId: fixedId(50, 2),
      sellerId,
      orderItemId: pending.itemId,
      salesAmount: pending.productAmount,
      settlementAmount: pending.productAmount,
      status: 'PENDING',
      eligibleAt: pending.confirmedAt!,
      settledAt: null,
      processedBy: null,
      createdAt: pending.confirmedAt!,
    },
  )

  const notifications: DemoNotification[] = [
    {
      notificationId: fixedId(60, 1),
      userId: customerId,
      type: 'TIME_DEAL_OPENING_SOON',
      title: '타임딜 오픈 임박',
      content: `${timeDeals[0].name} 타임딜이 ${formatKst(nowMs - 1 * HOUR)}에 시작돼요.`,
      referenceType: 'TIME_DEAL',
      referenceId: timeDeals[0].timeDealId,
      read: false,
      readAt: null,
      createdAt: iso(-1 * HOUR - 10 * MIN),
    },
    {
      notificationId: fixedId(60, 2),
      userId: customerId,
      type: 'TIME_DEAL_OPENING_SOON',
      title: '타임딜 오픈 임박',
      content: `${timeDeals[2].name} 타임딜이 ${formatKst(nowMs - 1 * DAY - 3 * HOUR)}에 시작돼요.`,
      referenceType: 'TIME_DEAL',
      referenceId: timeDeals[2].timeDealId,
      read: true,
      readAt: iso(-1 * DAY - 3 * HOUR),
      createdAt: iso(-1 * DAY - 3 * HOUR - 10 * MIN),
    },
  ]

  const seller = (
    id: string,
    input: { loginId: string; companyName: string; repName: string; bizRegNo: string; bizAddress: string; managerName: string },
    status: 'PENDING' | 'APPROVED',
    createdAgo: number,
  ) => ({
    id,
    ...input,
    managerPhone: '010-0000-0000',
    managerEmail: `${input.loginId}@example.com`,
    slackId: null,
    status,
    rejectReason: null,
    processedAt: status === 'APPROVED' ? iso(-createdAgo + DAY) : null,
    createdAt: iso(-createdAgo),
  })

  return {
    version: 2,
    seededAt: iso(0),
    users: [
      {
        id: customerId,
        username: DEMO_PROFILES.customer.username,
        name: DEMO_PROFILES.customer.name,
        slackId: null,
        createdAt: iso(-60 * DAY),
        deletedAt: null,
      },
    ],
    sellers: [
      seller(sellerId, { loginId: 'demo_seller', companyName: '파릇농장', repName: '박농부', bizRegNo: '123-45-67890', bizAddress: '경북 청송군 청송읍 파릇길 7', managerName: '박농부' }, 'APPROVED', 90 * DAY),
      seller(DEMO_IDS.pendingSellerA, { loginId: 'sunny_orchard', companyName: '햇살과수원', repName: '이햇살', bizRegNo: '234-56-78901', bizAddress: '충북 충주시 과수원로 12', managerName: '이햇살' }, 'PENDING', 2 * DAY),
      seller(DEMO_IDS.pendingSellerB, { loginId: 'green_field', companyName: '초록들녘', repName: '최들녘', bizRegNo: '345-67-89012', bizAddress: '전남 나주시 들녘길 45', managerName: '최들녘' }, 'PENDING', 5 * HOUR),
    ],
    addresses: [
      {
        addressId: fixedId(5, 1),
        userId: customerId,
        addressName: '집',
        recipientName: '김파릇',
        recipientPhone: '010-1234-5678',
        zipCode: '06236',
        addressBase: '서울 강남구 테헤란로 123',
        addressDetail: '파릇빌딩 5층',
        defaultAddress: true,
        createdAt: iso(-60 * DAY),
      },
      {
        addressId: fixedId(5, 2),
        userId: customerId,
        addressName: '회사',
        recipientName: '김파릇',
        recipientPhone: '010-1234-5678',
        zipCode: '04524',
        addressBase: '서울 중구 세종대로 110',
        addressDetail: '12층',
        defaultAddress: false,
        createdAt: iso(-20 * DAY),
      },
    ],
    products,
    stocks,
    timeDeals,
    subscriptions: [],
    notifications,
    orders,
    deliveries,
    refunds,
    settlements,
    images: [],
  }
}

/** 백엔드 알림 문구 형식 "M월 d일 HH:mm" (KST) */
export function formatKst(ms: number) {
  const date = new Date(ms + 9 * HOUR)
  const hh = String(date.getUTCHours()).padStart(2, '0')
  const mm = String(date.getUTCMinutes()).padStart(2, '0')
  return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일 ${hh}:${mm}`
}
