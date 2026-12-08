import { DEMO_UPLOAD_ORIGIN } from '../config'
import {
  changeStock,
  dealPrice,
  findProduct,
  findStock,
  findTimeDeal,
  refreshStock,
  syncProductWithStock,
  updateSaleStatus,
} from '../domain'
import {
  badRequest,
  conflict,
  cursorPage,
  forbidden,
  newId,
  notFound,
  nowIso,
  num,
  offsetPage,
  requireRole,
  requiredNum,
  requiredStr,
  str,
  type Ctx,
} from '../http'
import { route, type Route } from '../router'
import type {
  AppearanceType,
  DemoProduct,
  DemoState,
  DemoStock,
  DemoTimeDeal,
  ProductCategory,
  ProductStatus,
  SaleUnit,
} from '../types'
import { takeUpload } from '../uploads'

const CATEGORIES: ProductCategory[] = ['VEGETABLE', 'FRUIT', 'GRAIN', 'ETC']
const APPEARANCES: AppearanceType[] = ['NORMAL', 'UGLY']
const SALE_UNITS: SaleUnit[] = ['G', 'KG', 'EA', 'BOX']
const PUBLIC_STATUSES: ProductStatus[] = ['ON_SALE', 'SOLD_OUT']
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const MAX_IMAGE_SIZE = 10 * 1024 * 1024

// ---------- 응답 모양 ----------

const publicListItem = (product: DemoProduct) => ({
  productId: product.productId,
  name: product.name,
  category: product.category,
  price: product.price,
  appearanceType: product.appearanceType,
  origin: product.origin,
  imageUrl: product.imageUrl,
})

const publicDetail = (product: DemoProduct, stock: DemoStock) => ({
  productId: product.productId,
  category: product.category,
  name: product.name,
  description: product.description,
  price: product.price,
  appearanceType: product.appearanceType,
  origin: product.origin,
  harvestDate: product.harvestDate,
  saleUnit: product.saleUnit,
  unitQuantity: product.unitQuantity,
  status: product.status,
  availableQuantity: stock.availableQuantity,
  imageUrl: product.imageUrl,
})

const sellerListItem = (product: DemoProduct) => ({
  productId: product.productId,
  name: product.name,
  category: product.category,
  price: product.price,
  status: product.status,
  imageUrl: product.imageUrl,
})

const sellerDetail = (product: DemoProduct, stock: DemoStock) => ({
  productId: product.productId,
  category: product.category,
  name: product.name,
  description: product.description,
  price: product.price,
  appearanceType: product.appearanceType,
  origin: product.origin,
  harvestDate: product.harvestDate,
  saleUnit: product.saleUnit,
  unitQuantity: product.unitQuantity,
  status: product.status,
  stockId: stock.stockId,
  totalQuantity: stock.totalQuantity,
  availableQuantity: stock.availableQuantity,
  lowStockThreshold: stock.lowStockThreshold,
  stockStatus: stock.status,
  url: product.imageUrl,
})

const stockResponse = (stock: DemoStock) => ({
  stockId: stock.stockId,
  productId: stock.productId,
  totalQuantity: stock.totalQuantity,
  availableQuantity: stock.availableQuantity,
  status: stock.status,
})

const timeDealResponse = (deal: DemoTimeDeal) => ({
  timeDealId: deal.timeDealId,
  productId: deal.productId,
  sellerId: deal.sellerId,
  imageUrl: deal.imageUrl,
  name: deal.name,
  description: deal.description,
  productGrade: deal.productGrade,
  origin: deal.origin,
  harvestedDate: deal.harvestedDate,
  originalPrice: deal.originalPrice,
  discountRate: deal.discountRate,
  dealPrice: deal.dealPrice,
  startAt: deal.startAt,
  endAt: deal.endAt,
  maxPurchaseQuantity: deal.maxPurchaseQuantity,
  status: deal.status,
  stock: { ...deal.stock },
})

const timeDealStockResponse = (deal: DemoTimeDeal) => ({ timeDealId: deal.timeDealId, ...deal.stock })

const timeDealCreateResponse = (deal: DemoTimeDeal) => ({
  timeDealId: deal.timeDealId,
  productId: deal.productId,
  status: deal.status,
  startAt: deal.startAt,
  endAt: deal.endAt,
  createdAt: deal.createdAt,
})

// ---------- 공통 검증 ----------

function oneOf<T extends string>(values: T[], value: string | undefined, message: string): T {
  if (!value || !values.includes(value as T)) return badRequest(message)
  return value as T
}

function ownProduct(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  const product = findProduct(state, ctx.params.productId)
  if (product.sellerId !== userId) forbidden('상품 작업에 대한 권한이 없습니다.', 'PRODUCT_ACCESS_DENIED')
  return product
}

function ownTimeDeal(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  const deal = findTimeDeal(state, ctx.params.timeDealId)
  updateSaleStatus(deal, ctx.now)
  if (deal.sellerId !== userId) forbidden('해당 타임딜 작업에 대한 권한이 없습니다.', 'TIME_DEAL_ACCESS_DENIED')
  return deal
}

function validateProductFields(body: Record<string, unknown>, partial: boolean) {
  const has = (key: string) => body[key] !== undefined && body[key] !== null
  if (!partial || has('category')) oneOf(CATEGORIES, str(body, 'category'), '상품 카테고리는 필수입니다.')
  if (!partial || has('name')) {
    const name = requiredStr(body, 'name', '상품명은 필수입니다.')
    if (name.length > 150) badRequest('상품명은 150자를 초과할 수 없습니다.')
  }
  if (!partial || has('price')) {
    if (requiredNum(body, 'price', '상품 가격은 필수입니다.') < 0) badRequest('상품 가격은 0 이상이어야 합니다.')
  }
  if (!partial || has('appearanceType')) oneOf(APPEARANCES, str(body, 'appearanceType'), '외관 유형은 필수입니다.')
  if (!partial || has('origin')) {
    const origin = requiredStr(body, 'origin', '원산지는 필수입니다.')
    if (origin.length > 100) badRequest('원산지는 100자를 초과할 수 없습니다.')
  }
  if (!partial || has('harvestDate')) requiredStr(body, 'harvestDate', '수확일은 필수입니다.')
  if (!partial || has('saleUnit')) oneOf(SALE_UNITS, str(body, 'saleUnit'), '판매 단위는 필수입니다.')
  if (!partial || has('unitQuantity')) {
    if (requiredNum(body, 'unitQuantity', '판매 단위 수량은 필수입니다.') <= 0) {
      badRequest('판매 단위 수량은 0보다 커야 합니다.')
    }
  }
}

function attachImage(ctx: Ctx, state: DemoState, target: { imageUrl: string | null }, alreadyCode: string, alreadyMessage: string) {
  const imageId = requiredStr(ctx.body, 'imageId', '이미지 ID는 필수입니다.')
  const image = state.images.find((candidate) => candidate.imageId === imageId)
  if (!image) return notFound('IMAGE_NOT_FOUND', '이미지를 찾을 수 없습니다.')
  if (image.uploaderId !== ctx.auth?.userId) forbidden('해당 이미지 작업에 대한 권한이 없습니다.', 'IMAGE_ACCESS_DENIED')
  if (target.imageUrl) conflict(alreadyCode, alreadyMessage)
  target.imageUrl = image.imageUrl
  return null
}

function validatePeriod(startAt: string, endAt: string, now: number) {
  const start = Date.parse(startAt)
  const end = Date.parse(endAt)
  if (!Number.isFinite(start) || !Number.isFinite(end)) badRequest('판매 시작, 종료 일시를 확인해 주세요.')
  if (end <= start) badRequest('타임딜 종료일시는 시작일시보다 이후여야 합니다.', 'TIME_DEAL_INVALID_PERIOD')
  if (end <= now) badRequest('이미 끝난 기간으로는 타임딜을 만들 수 없습니다.', 'TIME_DEAL_INVALID_PERIOD')
}

function validateDiscountRate(rate: number) {
  if (rate < 0 || rate >= 100) badRequest('할인율은 0 이상 100 미만이어야 합니다.', 'TIME_DEAL_INVALID_DISCOUNT_RATE')
}

function validateDealStock(initialQuantity: number, lowStockThreshold: number, maxPurchaseQuantity: number) {
  if (maxPurchaseQuantity < 1) badRequest('최대 구매 수량은 1개 이상이어야 합니다.', 'TIME_DEAL_INVALID_MAX_PURCHASE_QUANTITY')
  if (initialQuantity < 1) badRequest('초기 재고는 1개 이상이어야 합니다.', 'TIME_DEAL_INVALID_STOCK_QUANTITY')
  if (lowStockThreshold < 0 || lowStockThreshold > initialQuantity) {
    badRequest('재고 부족 임계 수량은 0개 이상이며 초기 재고 이하이어야 합니다.', 'TIME_DEAL_INVALID_LOW_STOCK_THRESHOLD')
  }
  if (maxPurchaseQuantity > initialQuantity) {
    badRequest('1인당 최대 구매 수량은 초기 재고 수량을 넘을 수 없습니다.', 'TIME_DEAL_MAX_PURCHASE_QUANTITY_EXCEEDS_STOCK')
  }
}

function requireScheduled(deal: DemoTimeDeal, code: string, message: string) {
  if (deal.status !== 'SCHEDULED') conflict(code, message)
}

// ---------- 상품 핸들러 ----------

function searchPublicProducts(ctx: Ctx, state: DemoState) {
  const { keyword, category, appearanceType, status } = ctx.query
  const minPrice = ctx.query.minPrice ? Number(ctx.query.minPrice) : undefined
  const maxPrice = ctx.query.maxPrice ? Number(ctx.query.maxPrice) : undefined
  const sort = ctx.query.sort === 'price' ? 'price' : 'createdAt'
  const direction = ctx.query.direction?.toLowerCase() === 'asc' ? 'ASC' : 'DESC'
  const products = state.products.filter(
    (product) =>
      PUBLIC_STATUSES.includes(product.status) &&
      (!status || product.status === status) &&
      (!keyword || product.name.includes(keyword.trim())) &&
      (!category || product.category === category) &&
      (!appearanceType || product.appearanceType === appearanceType) &&
      (minPrice === undefined || product.price >= minPrice) &&
      (maxPrice === undefined || product.price <= maxPrice),
  )
  const page = cursorPage(ctx, products, {
    id: (product) => product.productId,
    sortValue: (product) => (sort === 'price' ? product.price : Date.parse(product.createdAt)),
    toCursor: (product) => (sort === 'price' ? String(product.price) : product.createdAt),
    parseCursor: (cursor) => (sort === 'price' ? Number(cursor) : Date.parse(cursor)),
    sortBy: sort,
    direction,
  })
  return { ...page, content: page.content.map(publicListItem) }
}

function createProduct(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  validateProductFields(ctx.body, false)
  const totalQuantity = requiredNum(ctx.body, 'totalQuantity', '초기 재고 수량은 필수입니다.')
  const lowStockThreshold = requiredNum(ctx.body, 'lowStockThreshold', '재고 부족 기준 수량은 필수입니다.')
  if (totalQuantity < 0) badRequest('초기 재고 수량은 0 이상이어야 합니다.')
  if (lowStockThreshold < 0) badRequest('재고 부족 기준 수량은 0 이상이어야 합니다.')
  const product: DemoProduct = {
    productId: newId(),
    sellerId: userId,
    category: str(ctx.body, 'category') as ProductCategory,
    name: str(ctx.body, 'name')!,
    description: str(ctx.body, 'description') ?? null,
    price: num(ctx.body, 'price')!,
    appearanceType: str(ctx.body, 'appearanceType') as AppearanceType,
    origin: str(ctx.body, 'origin')!,
    harvestDate: str(ctx.body, 'harvestDate')!,
    saleUnit: str(ctx.body, 'saleUnit') as SaleUnit,
    unitQuantity: num(ctx.body, 'unitQuantity')!,
    status: 'DRAFT',
    imageUrl: null,
    createdAt: nowIso(ctx),
  }
  const imageId = str(ctx.body, 'imageId')
  if (imageId) attachImage(ctx, state, product, 'PRODUCT_IMAGE_ALREADY_EXISTS', '상품에 이미 이미지가 연결되어 있습니다.')
  state.products.push(product)
  // ProductStock.create는 수량과 관계없이 AVAILABLE로 시작한다.
  state.stocks.push({
    stockId: newId(),
    productId: product.productId,
    totalQuantity,
    availableQuantity: totalQuantity,
    lowStockThreshold,
    status: 'AVAILABLE',
    deleted: false,
    createdAt: nowIso(ctx),
  })
  return { productId: product.productId, status: product.status }
}

function updateProduct(ctx: Ctx, state: DemoState) {
  const product = ownProduct(ctx, state)
  if (product.status !== 'DRAFT' && product.status !== 'SUSPENDED') {
    conflict('PRODUCT_NOT_MODIFIABLE', '판매 중이거나 품절인 상품은 수정할 수 없습니다. 판매 중지 후 수정해 주세요.')
  }
  validateProductFields(ctx.body, true)
  const body = ctx.body
  if (body.category != null) product.category = str(body, 'category') as ProductCategory
  if (body.name != null) product.name = str(body, 'name')!
  if (body.description != null) product.description = str(body, 'description')!
  if (body.price != null) product.price = num(body, 'price')!
  if (body.appearanceType != null) product.appearanceType = str(body, 'appearanceType') as AppearanceType
  if (body.origin != null) product.origin = str(body, 'origin')!
  if (body.harvestDate != null) product.harvestDate = str(body, 'harvestDate')!
  if (body.saleUnit != null) product.saleUnit = str(body, 'saleUnit') as SaleUnit
  if (body.unitQuantity != null) product.unitQuantity = num(body, 'unitQuantity')!
  return { productId: product.productId, status: product.status }
}

function changeProductStatus(ctx: Ctx, state: DemoState) {
  const product = ownProduct(ctx, state)
  const target = str(ctx.body, 'status')
  const notAllowed = () =>
    conflict('PRODUCT_STATUS_TRANSITION_NOT_ALLOWED', `허용되지 않은 상품 상태 변경입니다. (${product.status} → ${target})`)
  if (target === 'ON_SALE') {
    if (product.status !== 'DRAFT' && product.status !== 'SUSPENDED') notAllowed()
    const stock = findStock(state, product.productId)
    if (stock.status === 'SOLD_OUT' || stock.availableQuantity <= 0) {
      conflict('PRODUCT_STOCK_PRODUCT_NOT_ON_SALE', '판매 가능한 재고가 없어 판매를 시작할 수 없습니다. 재고를 먼저 등록해 주세요.')
    }
    product.status = 'ON_SALE'
  } else if (target === 'SUSPENDED') {
    if (product.status !== 'ON_SALE') notAllowed()
    product.status = 'SUSPENDED'
  } else {
    notAllowed()
  }
  return { productId: product.productId, status: product.status }
}

function deleteProduct(ctx: Ctx, state: DemoState) {
  const product = ownProduct(ctx, state)
  const stock = state.stocks.find((candidate) => candidate.productId === product.productId && !candidate.deleted)
  if (stock && stock.totalQuantity - stock.availableQuantity > 0) {
    conflict('PRODUCT_STOCK_DELETE_NOT_ALLOWED', '결제 대기 중인 주문이 있어 삭제할 수 없습니다.')
  }
  product.status = 'DELETED'
  if (stock) stock.deleted = true
  return null
}

function listStocks(ctx: Ctx, state: DemoState) {
  const auth = requireRole(ctx, 'SELLER', 'ADMIN')
  const status = ctx.query.status
  const stocks = state.stocks
    .filter((stock) => !stock.deleted)
    .filter((stock) => {
      const product = state.products.find((candidate) => candidate.productId === stock.productId)
      if (!product || product.status === 'DELETED') return false
      return auth.role === 'ADMIN' || product.sellerId === auth.userId
    })
    .filter((stock) => !status || stock.status === status)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  return offsetPage(ctx, stocks.map(stockResponse), { oneBased: true })
}

function updateStock(ctx: Ctx, state: DemoState) {
  const auth = requireRole(ctx, 'SELLER', 'ADMIN')
  const stock = findStock(state, ctx.params.productId)
  const product = findProduct(state, ctx.params.productId)
  if (auth.role === 'SELLER' && product.sellerId !== auth.userId) {
    forbidden('해당 상품에 대한 권한이 없습니다.', 'PRODUCT_STOCK_FORBIDDEN')
  }
  const totalQuantity = requiredNum(ctx.body, 'totalQuantity', '재고 수량을 입력해 주세요.')
  const reserved = stock.totalQuantity - stock.availableQuantity
  if (totalQuantity < 0 || !Number.isInteger(totalQuantity)) badRequest('재고 수량이 유효하지 않습니다.', 'PRODUCT_STOCK_INVALID_QUANTITY')
  if (totalQuantity < reserved) {
    badRequest(`결제 대기 중인 수량(${reserved}개)보다 적게 줄일 수 없습니다.`, 'PRODUCT_STOCK_INVALID_QUANTITY')
  }
  const previous = stock.status
  stock.totalQuantity = totalQuantity
  stock.availableQuantity = totalQuantity - reserved
  refreshStock(stock)
  syncProductWithStock(state, stock, previous)
  return stockResponse(stock)
}

// ---------- 이미지 ----------

function presignedUrl(ctx: Ctx) {
  requireRole(ctx, 'SELLER')
  const contentType = str(ctx.body, 'contentType')
  const fileSize = num(ctx.body, 'fileSize') ?? 0
  if (!contentType || !IMAGE_TYPES.includes(contentType)) {
    badRequest('지원하지 않는 이미지 형식입니다. (jpg, png, webp, gif)', 'IMAGE_INVALID_CONTENT_TYPE')
  }
  if (fileSize <= 0 || fileSize > MAX_IMAGE_SIZE) {
    badRequest('이미지 크기는 0바이트보다 크고 10MB 이하여야 합니다.', 'IMAGE_INVALID_FILE_SIZE')
  }
  const imageKey = `demo/${newId()}`
  return { imageKey, uploadUrl: `${DEMO_UPLOAD_ORIGIN}/${imageKey}` }
}

async function completeUpload(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  const imageKey = requiredStr(ctx.body, 'imageKey', '이미지 키가 올바르지 않습니다.')
  if (state.images.some((image) => image.imageKey === imageKey)) {
    conflict('IMAGE_KEY_ALREADY_EXISTS', '이미지 키가 이미 등록되어 있습니다.')
  }
  const imageUrl = await takeUpload(imageKey)
  if (!imageUrl) return notFound('IMAGE_UPLOAD_NOT_FOUND', '업로드된 이미지 파일을 찾을 수 없습니다.')
  const image = { imageId: newId(), imageKey, imageUrl, uploaderId: userId }
  state.images.push(image)
  return { imageId: image.imageId, imageUrl: image.imageUrl }
}

// ---------- 타임딜 핸들러 ----------

function createTimeDeal(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  const body = ctx.body
  const name = requiredStr(body, 'name', '타임딜 상품명은 필수입니다.')
  if (name.length > 150) badRequest('타임딜 상품명은 150자를 넘을 수 없습니다.', 'TIME_DEAL_INVALID_NAME')
  const productGrade = oneOf(APPEARANCES, str(body, 'productGrade'), '타임딜 상품 품질은 필수입니다.')
  const origin = requiredStr(body, 'origin', '생산지는 필수입니다.')
  const harvestedDate = requiredStr(body, 'harvestedDate', '수확일은 필수입니다.')
  const originalPrice = requiredNum(body, 'originalPrice', '정가를 입력해 주세요.')
  if (originalPrice <= 0) badRequest('타임딜 판매 가격은 0보다 커야 합니다.', 'TIME_DEAL_INVALID_PRICE')
  const discountRate = requiredNum(body, 'discountRate', '할인율을 입력해 주세요.')
  validateDiscountRate(discountRate)
  const startAt = requiredStr(body, 'startAt', '시작 일시를 입력해 주세요.')
  const endAt = requiredStr(body, 'endAt', '종료 일시를 입력해 주세요.')
  validatePeriod(startAt, endAt, ctx.now)
  const maxPurchaseQuantity = requiredNum(body, 'maxPurchaseQuantity', '최대 구매 수량을 입력해 주세요.')
  const initialQuantity = requiredNum(body, 'initialQuantity', '초기 재고를 입력해 주세요.')
  const lowStockThreshold = requiredNum(body, 'lowStockThreshold', '재고 부족 기준 수량을 입력해 주세요.')
  validateDealStock(initialQuantity, lowStockThreshold, maxPurchaseQuantity)
  const deal: DemoTimeDeal = {
    timeDealId: newId(),
    productId: null,
    sellerId: userId,
    imageUrl: null,
    name,
    description: str(body, 'description') ?? '',
    productGrade,
    origin,
    harvestedDate,
    originalPrice,
    discountRate,
    dealPrice: dealPrice(originalPrice, discountRate),
    startAt: new Date(startAt).toISOString(),
    endAt: new Date(endAt).toISOString(),
    maxPurchaseQuantity,
    status: 'SCHEDULED',
    deleted: false,
    createdAt: nowIso(ctx),
    updatedAt: nowIso(ctx),
    stock: { availableQuantity: initialQuantity, reservedQuantity: 0, soldQuantity: 0, lowStockThreshold },
  }
  state.timeDeals.push(deal)
  return timeDealCreateResponse(deal)
}

function convertTimeDeal(ctx: Ctx, state: DemoState) {
  const { userId } = requireRole(ctx, 'SELLER')
  const body = ctx.body
  const productId = requiredStr(body, 'productId', '상품을 선택해 주세요.')
  const quantity = requiredNum(body, 'quantity', '타임딜로 옮길 수량을 입력해 주세요.')
  const discountRate = requiredNum(body, 'discountRate', '할인율을 입력해 주세요.')
  const startAt = requiredStr(body, 'startAt', '시작 일시를 입력해 주세요.')
  const endAt = requiredStr(body, 'endAt', '종료 일시를 입력해 주세요.')
  const maxPurchaseQuantity = requiredNum(body, 'maxPurchaseQuantity', '최대 구매 수량을 입력해 주세요.')
  const lowStockThreshold = requiredNum(body, 'lowStockThreshold', '재고 부족 기준 수량을 입력해 주세요.')
  const product = findProduct(state, productId)
  if (product.sellerId !== userId) forbidden('해당 상품에 대한 권한이 없습니다.', 'PRODUCT_STOCK_FORBIDDEN')
  validateDiscountRate(discountRate)
  validatePeriod(startAt, endAt, ctx.now)
  validateDealStock(quantity, lowStockThreshold, maxPurchaseQuantity)
  const stock = findStock(state, productId)
  if (quantity <= 0) badRequest('재고 수량이 유효하지 않습니다.', 'PRODUCT_STOCK_INVALID_QUANTITY')
  if (stock.availableQuantity < quantity) {
    conflict('PRODUCT_STOCK_SHORTAGE', `일반 상품의 판매 가능 재고(${stock.availableQuantity}개)보다 많이 옮길 수 없습니다.`)
  }
  const start = new Date(startAt).toISOString()
  const end = new Date(endAt).toISOString()
  const duplicated = state.timeDeals.some(
    (deal) => !deal.deleted && deal.productId === productId && deal.startAt === start && deal.endAt === end,
  )
  if (duplicated) conflict('TIME_DEAL_CONVERSION_ALREADY_EXISTS', '이미 같은 기간으로 전환된 타임딜이 있습니다.')
  changeStock(state, productId, -quantity, -quantity)
  const deal: DemoTimeDeal = {
    timeDealId: newId(),
    productId,
    sellerId: userId,
    imageUrl: product.imageUrl,
    name: product.name,
    description: product.description ?? '',
    productGrade: product.appearanceType,
    origin: product.origin,
    harvestedDate: product.harvestDate,
    originalPrice: product.price,
    discountRate,
    dealPrice: dealPrice(product.price, discountRate),
    startAt: start,
    endAt: end,
    maxPurchaseQuantity,
    status: 'SCHEDULED',
    deleted: false,
    createdAt: nowIso(ctx),
    updatedAt: nowIso(ctx),
    stock: { availableQuantity: quantity, reservedQuantity: 0, soldQuantity: 0, lowStockThreshold },
  }
  state.timeDeals.push(deal)
  return timeDealCreateResponse(deal)
}

function updateTimeDeal(ctx: Ctx, state: DemoState) {
  const deal = ownTimeDeal(ctx, state)
  requireScheduled(deal, 'TIME_DEAL_UPDATE_NOT_ALLOWED', '시작 전(SCHEDULED) 타임딜만 수정할 수 있습니다.')
  const body = ctx.body
  const name = str(body, 'name')
  if (name !== undefined && (!name.trim() || name.length > 150)) {
    badRequest('타임딜 상품명은 비어 있을 수 없으며 150자를 넘을 수 없습니다.', 'TIME_DEAL_INVALID_NAME')
  }
  const originalPrice = num(body, 'originalPrice') ?? deal.originalPrice
  if (originalPrice <= 0) badRequest('타임딜 판매 가격은 0보다 커야 합니다.', 'TIME_DEAL_INVALID_PRICE')
  const discountRate = num(body, 'discountRate') ?? deal.discountRate
  validateDiscountRate(discountRate)
  const startAt = str(body, 'startAt') ? new Date(str(body, 'startAt')!).toISOString() : deal.startAt
  const endAt = str(body, 'endAt') ? new Date(str(body, 'endAt')!).toISOString() : deal.endAt
  validatePeriod(startAt, endAt, ctx.now)
  const maxPurchaseQuantity = num(body, 'maxPurchaseQuantity') ?? deal.maxPurchaseQuantity
  if (maxPurchaseQuantity < 1) badRequest('최대 구매 수량은 1개 이상이어야 합니다.', 'TIME_DEAL_INVALID_MAX_PURCHASE_QUANTITY')
  if (name !== undefined) deal.name = name
  if (body.description != null) deal.description = str(body, 'description')!
  if (body.productGrade != null) deal.productGrade = oneOf(APPEARANCES, str(body, 'productGrade'), '타임딜 상품 품질은 필수입니다.')
  if (body.origin != null) deal.origin = str(body, 'origin')!
  if (body.harvestedDate != null) deal.harvestedDate = str(body, 'harvestedDate')!
  deal.originalPrice = originalPrice
  deal.discountRate = discountRate
  deal.dealPrice = dealPrice(originalPrice, discountRate)
  deal.startAt = startAt
  deal.endAt = endAt
  deal.maxPurchaseQuantity = maxPurchaseQuantity
  deal.updatedAt = nowIso(ctx)
  updateSaleStatus(deal, ctx.now)
  return { timeDealId: deal.timeDealId, status: deal.status, updatedAt: deal.updatedAt }
}

function adjustDealStock(deal: DemoTimeDeal, delta: number) {
  if (!Number.isInteger(delta) || delta === 0 || deal.stock.availableQuantity + delta < 1) {
    badRequest('재고 조정 후 판매 가능 재고는 1개 이상이어야 합니다.', 'TIME_DEAL_INVALID_STOCK_ADJUST_QUANTITY')
  }
  if (deal.status !== 'SCHEDULED') {
    conflict('TIME_DEAL_STOCK_ADJUST_NOT_ALLOWED', '시작 전(SCHEDULED) 타임딜의 재고만 조정할 수 있습니다.')
  }
}

// ---------- 라우트 ----------

export const catalogRoutes: Route[] = [
  route('GET', '/api/v1/products', searchPublicProducts),
  route('GET', '/api/v1/products/:productId', (ctx, state) => {
    const product = state.products.find(
      (candidate) => candidate.productId === ctx.params.productId && PUBLIC_STATUSES.includes(candidate.status),
    )
    if (!product) return notFound('PRODUCT_NOT_FOUND', '상품을 찾을 수 없습니다.')
    return publicDetail(product, findStock(state, product.productId))
  }),

  route('GET', '/api/v1/seller/products', (ctx, state) => {
    const { userId } = requireRole(ctx, 'SELLER')
    const { keyword, category, status, appearanceType } = ctx.query
    const products = state.products
      .filter(
        (product) =>
          product.sellerId === userId &&
          product.status !== 'DELETED' &&
          (!keyword || product.name.includes(keyword.trim())) &&
          (!category || product.category === category) &&
          (!status || product.status === status) &&
          (!appearanceType || product.appearanceType === appearanceType),
      )
      .sort((a, b) => {
        const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt)
        return ctx.query.direction?.toLowerCase() === 'asc' ? -diff : diff
      })
    return offsetPage(ctx, products.map(sellerListItem), { oneBased: true })
  }),
  route('POST', '/api/v1/seller/products', createProduct),
  route('GET', '/api/v1/seller/products/:productId', (ctx, state) => {
    const product = ownProduct(ctx, state)
    return sellerDetail(product, findStock(state, product.productId))
  }),
  route('PATCH', '/api/v1/seller/products/:productId/status', changeProductStatus),
  route('PATCH', '/api/v1/seller/products/:productId', updateProduct),
  route('DELETE', '/api/v1/seller/products/:productId', deleteProduct),
  route('POST', '/api/v1/seller/products/:productId/images', (ctx, state) => {
    const product = ownProduct(ctx, state)
    return attachImage(ctx, state, product, 'PRODUCT_IMAGE_ALREADY_EXISTS', '상품에 이미 이미지가 연결되어 있습니다.')
  }),

  route('GET', '/api/v1/stocks', listStocks),
  route('PATCH', '/api/v1/stocks/:productId', updateStock),

  route('POST', '/api/v1/images/presigned-url', presignedUrl),
  route('POST', '/api/v1/images/complete', completeUpload),

  route('GET', '/api/v1/time-deals', (ctx, state) => {
    const status = ctx.query.status || 'ACTIVE'
    const deals = state.timeDeals.filter((deal) => !deal.deleted && deal.status === status)
    const page = cursorPage(ctx, deals, {
      id: (deal) => deal.timeDealId,
      sortValue: (deal) => Date.parse(deal.createdAt),
    })
    return { ...page, content: page.content.map(timeDealResponse) }
  }),
  route('GET', '/api/v1/time-deals/:timeDealId', (ctx, state) =>
    timeDealResponse(findTimeDeal(state, ctx.params.timeDealId)),
  ),

  route('GET', '/api/v1/seller/time-deals/stocks', (ctx, state) => {
    const { userId } = requireRole(ctx, 'SELLER')
    const deals = state.timeDeals.filter((deal) => !deal.deleted && deal.sellerId === userId)
    const page = cursorPage(ctx, deals, { id: (deal) => deal.timeDealId, sortValue: (deal) => Date.parse(deal.createdAt) })
    return { ...page, content: page.content.map(timeDealStockResponse) }
  }),
  route('GET', '/api/v1/seller/time-deals', (ctx, state) => {
    const { userId } = requireRole(ctx, 'SELLER')
    const deals = state.timeDeals.filter((deal) => !deal.deleted && deal.sellerId === userId)
    const page = cursorPage(ctx, deals, { id: (deal) => deal.timeDealId, sortValue: (deal) => Date.parse(deal.createdAt) })
    return { ...page, content: page.content.map(timeDealResponse) }
  }),
  route('POST', '/api/v1/seller/time-deals', createTimeDeal),
  route('POST', '/api/v1/seller/time-deals/conversions', convertTimeDeal),
  route('PATCH', '/api/v1/seller/time-deals/:timeDealId/stop', (ctx, state) => {
    const deal = ownTimeDeal(ctx, state)
    if (deal.status !== 'ACTIVE') conflict('TIME_DEAL_NOT_ACTIVE', '판매 중(ACTIVE)인 타임딜만 중단할 수 있습니다.')
    deal.status = 'STOPPED'
    deal.updatedAt = nowIso(ctx)
    return { timeDealId: deal.timeDealId, status: deal.status }
  }),
  route('PATCH', '/api/v1/seller/time-deals/:timeDealId/stock', (ctx, state) => {
    const deal = ownTimeDeal(ctx, state)
    const delta = requiredNum(ctx.body, 'quantity', '조정할 수량을 입력해 주세요.')
    adjustDealStock(deal, delta)
    deal.stock.availableQuantity += delta
    const { lowStockThreshold: _threshold, ...stock } = timeDealStockResponse(deal)
    return stock
  }),
  route('GET', '/api/v1/seller/time-deals/:timeDealId/stock', (ctx, state) =>
    timeDealStockResponse(ownTimeDeal(ctx, state)),
  ),
  route('POST', '/api/v1/seller/time-deals/:timeDealId/stock/transfer', (ctx, state) => {
    const deal = ownTimeDeal(ctx, state)
    const productId = requiredStr(ctx.body, 'productId', '상품 ID는 필수입니다.')
    const quantity = requiredNum(ctx.body, 'quantity', '옮길 수량을 입력해 주세요.')
    if (!deal.productId || deal.productId !== productId) {
      conflict('TIME_DEAL_STOCK_TRANSFER_NOT_ALLOWED', '연결된 상품이 없는 타임딜의 재고는 이동할 수 없습니다.')
    }
    adjustDealStock(deal, quantity)
    // quantity > 0: 일반 상품 → 타임딜, quantity < 0: 타임딜 → 일반 상품
    const stock = findStock(state, productId)
    if (quantity > 0 && stock.availableQuantity < quantity) {
      conflict('PRODUCT_STOCK_SHORTAGE', '요청 수량이 일반 상품 재고를 초과합니다.')
    }
    changeStock(state, productId, -quantity, -quantity)
    deal.stock.availableQuantity += quantity
    return {
      timeDealId: deal.timeDealId,
      productId,
      quantity,
      availableQuantity: deal.stock.availableQuantity,
      reservedQuantity: deal.stock.reservedQuantity,
      soldQuantity: deal.stock.soldQuantity,
      productAvailableQuantity: findStock(state, productId).availableQuantity,
    }
  }),
  route('POST', '/api/v1/seller/time-deals/:timeDealId/images', (ctx, state) => {
    const deal = ownTimeDeal(ctx, state)
    return attachImage(ctx, state, deal, 'TIME_DEAL_IMAGE_ALREADY_EXISTS', '타임딜에 이미 이미지가 연결되어 있습니다.')
  }),
  route('PATCH', '/api/v1/seller/time-deals/:timeDealId', updateTimeDeal),
  route('DELETE', '/api/v1/seller/time-deals/:timeDealId', (ctx, state) => {
    const deal = ownTimeDeal(ctx, state)
    if (deal.status === 'ACTIVE') conflict('TIME_DEAL_ACTIVE_DELETE_NOT_ALLOWED', '판매 중인 타임딜은 삭제할 수 없습니다.')
    requireScheduled(deal, 'TIME_DEAL_INVALID_STATUS', '시작 전(SCHEDULED) 타임딜만 삭제할 수 있습니다.')
    if (deal.stock.reservedQuantity > 0 || deal.stock.soldQuantity > 0) {
      conflict('TIME_DEAL_STOCK_DELETE_NOT_ALLOWED', '선점 또는 판매된 수량이 있는 재고는 삭제할 수 없습니다.')
    }
    deal.deleted = true
    return null
  }),
]
