export type DemoRole = 'CUSTOMER' | 'SELLER' | 'ADMIN' | 'PENDING_SELLER'

export type ProductCategory = 'VEGETABLE' | 'FRUIT' | 'GRAIN' | 'ETC'
export type AppearanceType = 'NORMAL' | 'UGLY'
export type ProductStatus = 'DRAFT' | 'ON_SALE' | 'SOLD_OUT' | 'SUSPENDED' | 'DELETED'
export type SaleUnit = 'G' | 'KG' | 'EA' | 'BOX'
export type StockStatus = 'AVAILABLE' | 'LOW_STOCK' | 'SOLD_OUT'
export type TimeDealStatus = 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'STOPPED'
export type SellerStatus = 'PENDING' | 'APPROVED' | 'REJECTED'
export type OrderStatus = 'CREATED' | 'STOCK_RESERVED' | 'PAYMENT_PENDING' | 'PAID' | 'ABORTED'
export type OrderType = 'NORMAL' | 'TIME_DEAL'
export type GroupStatus = 'PENDING' | 'PREPARING' | 'SHIPPED' | 'DELIVERED' | 'CANCELED'
export type ItemStatus = 'ORDERED' | 'CANCELED' | 'REFUND_REQUESTED' | 'REFUNDED' | 'CONFIRMED'
export type PaymentStatus = 'READY' | 'IN_PROGRESS' | 'DONE' | 'PARTIAL_CANCELED' | 'CANCELED' | 'ABORTED'
export type DeliveryStatus = 'PREPARING' | 'SHIPPED' | 'DELIVERED'
export type RefundStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELED'
export type SettlementStatus = 'PENDING' | 'COMPLETED'

export type DemoUser = {
  id: string
  username: string
  name: string
  slackId: string | null
  createdAt: string
  deletedAt: string | null
}

export type DemoSeller = {
  id: string
  loginId: string
  companyName: string
  bizRegNo: string
  repName: string
  bizAddress: string
  managerName: string
  managerPhone: string
  managerEmail: string
  slackId: string | null
  status: SellerStatus
  rejectReason: string | null
  processedAt: string | null
  createdAt: string
}

export type DemoAddress = {
  addressId: string
  userId: string
  addressName: string | null
  recipientName: string | null
  recipientPhone: string | null
  zipCode: string | null
  addressBase: string | null
  addressDetail: string | null
  defaultAddress: boolean
  createdAt: string
}

export type DemoProduct = {
  productId: string
  sellerId: string
  category: ProductCategory
  name: string
  description: string | null
  price: number
  appearanceType: AppearanceType
  origin: string
  harvestDate: string
  saleUnit: SaleUnit
  unitQuantity: number
  status: ProductStatus
  imageUrl: string | null
  createdAt: string
}

export type DemoStock = {
  stockId: string
  productId: string
  totalQuantity: number
  availableQuantity: number
  lowStockThreshold: number
  status: StockStatus
  deleted: boolean
  createdAt: string
}

export type DemoTimeDeal = {
  timeDealId: string
  productId: string | null
  sellerId: string
  imageUrl: string | null
  name: string
  description: string
  productGrade: AppearanceType
  origin: string
  harvestedDate: string
  originalPrice: number
  discountRate: number
  dealPrice: number
  startAt: string
  endAt: string
  maxPurchaseQuantity: number
  status: TimeDealStatus
  deleted: boolean
  createdAt: string
  updatedAt: string
  stock: {
    availableQuantity: number
    reservedQuantity: number
    soldQuantity: number
    lowStockThreshold: number
  }
}

export type DemoSubscription = {
  userId: string
  timeDealId: string
  subscribed: boolean
}

export type DemoNotification = {
  notificationId: string
  userId: string
  type: 'TIME_DEAL_OPENING_SOON'
  title: string
  content: string
  referenceType: 'TIME_DEAL'
  referenceId: string
  read: boolean
  readAt: string | null
  createdAt: string
}

export type DemoRecipient = {
  recipientName: string
  recipientPhone: string
  zipCode: string
  addressBase: string
  addressDetail?: string
  deliveryRequest?: string
}

export type DemoOrderItem = {
  orderItemId: string
  productId: string | null
  timeDealId: string | null
  productName: string
  quantity: number
  unitPrice: number
  itemStatus: ItemStatus
  confirmedAt: string | null
}

export type DemoDeliveryGroup = {
  deliveryGroupId: string
  sellerId: string
  groupStatus: GroupStatus
  productAmount: number
  deliveryFee: number
  items: DemoOrderItem[]
}

export type DemoPayment = {
  paymentId: string
  paymentStatus: PaymentStatus
  paymentMethod: 'CREDIT_CARD' | 'TOSS_PAY'
  totalAmount: number
  canceledAmount: number
  approvedAt: string | null
  receiptUrl: string | null
  paymentKey: string | null
  idempotencyKey: string
}

export type DemoCancel = {
  cancelId: string
  cancelReasonCode: string
  cancelReason: string | null
  canceledByType: 'CUSTOMER' | 'SELLER'
  cancelProductAmount: number
  cancelDeliveryFee: number
  cancelTotalAmount: number
  refundRequired: boolean
  canceledAt: string
}

export type DemoOrder = {
  orderId: string
  orderNo: string
  userId: string
  orderType: OrderType
  orderStatus: OrderStatus
  totalProductAmount: number
  totalDeliveryFee: number
  canceledAmount: number
  expiresAt: string
  orderedAt: string
  paidAt: string | null
  recipient: DemoRecipient
  payment: DemoPayment | null
  cancels: DemoCancel[]
  deliveryGroups: DemoDeliveryGroup[]
}

export type DemoDelivery = {
  deliveryId: string
  deliveryGroupId: string
  orderId: string
  customerId: string
  sellerId: string
  status: DeliveryStatus
  trackingNumber: string | null
  shippedAt: string | null
  deliveredAt: string | null
  /** 데모에서 발송한 배송만 이 시각에 자동 배송 완료된다. */
  autoDeliverAt: string | null
  createdAt: string
}

export type DemoRefund = {
  refundId: string
  orderItemId: string
  customerId: string
  sellerId: string
  status: RefundStatus
  refundAmount: number
  reason: string
  rejectionReason: string | null
  requestedAt: string
  canceledAt: string | null
  processedAt: string | null
  processedBy: string | null
  createdAt: string
}

export type DemoSettlement = {
  settlementId: string
  sellerId: string
  orderItemId: string
  salesAmount: number
  settlementAmount: number
  status: SettlementStatus
  eligibleAt: string
  settledAt: string | null
  processedBy: string | null
  createdAt: string
}

export type DemoImage = {
  imageId: string
  imageKey: string
  imageUrl: string
  uploaderId: string
}

export type DemoState = {
  version: 2
  seededAt: string
  users: DemoUser[]
  sellers: DemoSeller[]
  addresses: DemoAddress[]
  products: DemoProduct[]
  stocks: DemoStock[]
  timeDeals: DemoTimeDeal[]
  subscriptions: DemoSubscription[]
  notifications: DemoNotification[]
  orders: DemoOrder[]
  deliveries: DemoDelivery[]
  refunds: DemoRefund[]
  settlements: DemoSettlement[]
  images: DemoImage[]
}
