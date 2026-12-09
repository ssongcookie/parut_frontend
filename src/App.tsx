import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { adminLogin, login, logout, signup } from './features/auth/api'
import { useDeleteMyInfo, useMyInfo, useUpdateMyInfo } from './features/auth/hooks'
import { useProcessSellerApplication, useSellerApplications } from './features/admin/hooks'
import type { SellerApplication, SellerStatus } from './features/admin/api'
import {
  applyAsSeller,
  sellerLogin,
  type SellerApplicationRequest,
  type SellerUpdateInput,
} from './features/sellers/api'
import { useMySellerApplicationStatus, useMySellerInfo, useUpdateMySellerInfo } from './features/sellers/hooks'
import { useSellerProduct, useSellerProductMutations, useSellerProducts, useSellerStocks, useSellerTimeDeals } from './features/seller-products/hooks'
import type { AppearanceType, ProductCategory, ProductStatus, SaleUnit } from './features/seller-products/api'
import {
  useCreateOrder,
  useCreateTimeDealOrder,
  useCancelOrder,
  useConfirmPayment,
  useConfirmOrderItem,
  useOrder,
  useOrders,
  usePreparePayment,
} from './features/orders/hooks'
import { cancelOrder, getOrder, type Recipient } from './features/orders/api'
import type { ApiProduct, ApiProductDetail } from './features/products/api'
import { useProduct, useProducts } from './features/products/hooks'
import { useApproveRefunds, useCancelRefund, useRefunds, useRejectRefund, useRequestRefund } from './features/refunds/hooks'
import type { Refund } from './features/refunds/api'
import { useDeliveries, useSellerDeliveries, useStartDelivery } from './features/delivery/hooks'
import type { Delivery } from './features/delivery/api'
import { useAdminSettlements, useCompleteSettlements, useSellerSettlements } from './features/settlements/hooks'
import { getAdminSettlements, summarizeCompletion, type SettlementStatus } from './features/settlements/api'
import { useAdminDeliveries, useAdminRefunds } from './features/admin/operations'
import {
  useAddresses,
  useCreateAddress,
  useDeleteAddress,
  useSetDefaultAddress,
  useUpdateAddress,
} from './features/addresses/hooks'
import type { Address } from './features/addresses/api'
import type { ApiTimeDeal, TimeDealListStatus, TimeDealStatus } from './features/timedeals/api'
import { useTimeDeal, useTimeDeals } from './features/timedeals/hooks'
import type { ApiNotification } from './features/notifications/api'
import {
  useMarkNotificationAsRead,
  useNotifications,
  useTimeDealSubscription,
  useTimeDealSubscriptionStatus,
  useUnreadNotificationCount,
} from './features/notifications/hooks'
import { authStorage } from './lib/api'
import { isDemo, resetDemo, switchDemoRole } from './demo'
import { getTossWidgets } from './lib/toss'

type Product = {
  id: string
  productId?: string
  name: string
  category: string
  price: number
  originalPrice?: number
  unit: string
  stock: number
  lowStockThreshold?: number
  seller: string
  accent: string
  imageUrl?: string | null
  timeDeal?: boolean
  endsAt?: string
  startAt?: string
  endAt?: string
  timeDealStatus?: TimeDealStatus
  maxPurchaseQuantity?: number
  discountRate?: number
}


const money = (value: number) => `${value.toLocaleString('ko-KR')}원`
const checkoutDraftKey = 'parut.checkout.draft'
const pendingPaymentOrderKey = 'parut.pending-payment-order-id'

type CheckoutState = {
  productId?: string
  timeDealId?: string
  timeDeal?: boolean
  quantity?: number
}

function readCheckoutDraft(): CheckoutState | null {
  const saved = sessionStorage.getItem(checkoutDraftKey)
  if (!saved) return null
  try {
    return JSON.parse(saved) as CheckoutState
  } catch {
    sessionStorage.removeItem(checkoutDraftKey)
    return null
  }
}

async function cancelUnpaidOrder(orderId: string) {
  const order = await getOrder(orderId)
  const orderItemIds = order.deliveryGroups.flatMap((group) =>
    group.items.filter((item) => item.cancelable).map((item) => item.orderItemId),
  )

  if (orderItemIds.length === 0) return false

  await cancelOrder({
    orderId,
    orderItemIds,
    cancelReason: '결제창 취소',
  })
  return true
}

const categoryMap: Record<string, ApiProduct['category']> = {
  채소: 'VEGETABLE',
  과일: 'FRUIT',
  곡물: 'GRAIN',
}

function productFromApi(product: ApiProduct | ApiProductDetail): Product {
  const category =
    product.category === 'FRUIT'
      ? '과일'
      : product.category === 'GRAIN'
        ? '곡물'
        : product.category === 'VEGETABLE'
          ? '채소'
          : '기타'
  return {
    id: product.productId,
    productId: product.productId,
    name: product.name,
    imageUrl: 'imageUrl' in product ? product.imageUrl : null,
    category,
    price: product.price,
    unit:
      'saleUnit' in product
        ? `${product.unitQuantity}${product.saleUnit === 'KG' ? 'kg' : product.saleUnit.toLowerCase()}`
        : '상품 단위',
    stock: 'availableQuantity' in product ? product.availableQuantity : 0,
    lowStockThreshold: product.lowStockThreshold,
    seller: product.origin,
    accent:
      category === '과일'
        ? 'from-rose-200 to-red-100'
        : category === '곡물'
          ? 'from-yellow-100 to-stone-100'
          : 'from-emerald-200 to-lime-100',
    timeDeal: false,
  }
}

function timeDealFromApi(timeDeal: ApiTimeDeal): Product {
  return {
    id: timeDeal.timeDealId,
    productId: timeDeal.productId,
    name: timeDeal.name,
    imageUrl: timeDeal.imageUrl,
    category: '타임딜',
    price: timeDeal.dealPrice,
    originalPrice: timeDeal.originalPrice,
    unit: timeDeal.productGrade === 'UGLY' ? '못난이 상품' : '일반 상품',
    stock: timeDeal.stock.availableQuantity,
    lowStockThreshold: timeDeal.stock.lowStockThreshold,
    seller: timeDeal.origin,
    accent:
      timeDeal.productGrade === 'UGLY'
        ? 'from-orange-200 to-amber-100'
        : 'from-rose-200 to-red-100',
    timeDeal: true,
    startAt: timeDeal.startAt,
    endAt: timeDeal.endAt,
    timeDealStatus: timeDeal.status,
    maxPurchaseQuantity: timeDeal.maxPurchaseQuantity,
    discountRate: timeDeal.discountRate,
  }
}

function remainingSeconds(endAt?: string) {
  if (!endAt) return null
  const seconds = Math.floor((new Date(endAt).getTime() - Date.now()) / 1000)
  return Number.isNaN(seconds) ? null : Math.max(0, seconds)
}

function isLowStock(product: Product) {
  return (
    product.lowStockThreshold !== undefined &&
    product.stock <= product.lowStockThreshold &&
    product.stock > 0
  )
}

function formatRemainingTime(seconds: number) {
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3_600)
  const minutes = Math.floor((seconds % 3_600) / 60)
  const restSeconds = seconds % 60
  const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(restSeconds).padStart(2, '0')}`
  return days > 0 ? `${days}일 ${clock}` : clock
}

// 남은 시간(초)과 화면용 문자열. 0초가 되면 done이 true
function useRemainingTime(endAt?: string) {
  const [seconds, setSeconds] = useState(() => remainingSeconds(endAt))

  useEffect(() => {
    const update = () => setSeconds(remainingSeconds(endAt))
    update()
    if (!endAt) return
    const timer = window.setInterval(update, 1_000)
    return () => window.clearInterval(timer)
  }, [endAt])

  return {
    text: seconds === null ? null : formatRemainingTime(seconds),
    done: seconds === 0,
  }
}

function timeDealCountdownLabel(scheduled: boolean, countdown: { text: string | null; done: boolean }) {
  if (!countdown.text) return null
  if (countdown.done) return scheduled ? '지금 오픈' : '판매 종료'
  return scheduled ? `${countdown.text} 후 오픈` : `${countdown.text} 남음`
}

// 기존 선 아이콘(알림 벨)과 같은 굵기의 아이콘
function Icon({ name, className = 'h-5 w-5' }: { name: 'home' | 'leaf' | 'clock' | 'box' | 'user' | 'store' | 'shield' | 'bell'; className?: string }) {
  const paths: Record<typeof name, string> = {
    home: 'M3 11l9-7 9 7M5 10v10h14V10',
    leaf: 'M5 19c0-8 6-14 15-14 0 9-6 15-14 15M5 19l7-7',
    clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
    box: 'M3 7l9-4 9 4v10l-9 4-9-4V7zM3 7l9 4 9-4M12 11v10',
    user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21c1-4 4-6 8-6s7 2 8 6',
    store: 'M4 10h16l-1-5H5l-1 5zM5 10v10h14V10M9 20v-5h6v5',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  }
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

// 개발자용 오류 문구 대신 사용자에게 보여 줄 문구
function errorMessage(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: { message?: string } } } | null)?.response?.data
  return data?.message ?? fallback
}

function StatusBadge({
  children,
  tone = 'slate',
}: {
  children: string
  tone?: 'green' | 'orange' | 'blue' | 'red' | 'slate'
}) {
  const styles = {
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    orange: 'bg-orange-50 text-orange-700 ring-orange-600/20',
    blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
    red: 'bg-red-50 text-red-700 ring-red-600/20',
    slate: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  }
  return (
    <span
      className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${styles[tone]}`}
    >
      {children}
    </span>
  )
}

function ProductVisual({
  product,
  large = false,
  compact = false,
  showTimeDealBadge = true,
}: {
  product: Product
  large?: boolean
  compact?: boolean
  showTimeDealBadge?: boolean
}) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null)
  const hasImage = Boolean(product.imageUrl) && failedImageUrl !== product.imageUrl
  return (
    <div
      className={`relative flex ${large ? 'h-80' : compact ? 'h-24' : 'h-48'} w-full items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${product.accent}`}
    >
      {hasImage ? (
        <img
          src={product.imageUrl ?? undefined}
          alt={product.name}
          className={`h-full w-full ${compact ? 'object-contain p-1' : 'object-cover'}`}
          onError={() => setFailedImageUrl(product.imageUrl ?? null)}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 text-slate-500/80">
          <Icon name="leaf" className={large ? 'h-14 w-14' : compact ? 'h-6 w-6' : 'h-10 w-10'} />
          {!compact && <span className="text-xs font-medium">사진 준비 중</span>}
        </div>
      )}
      {product.timeDeal && showTimeDealBadge && !compact && (
        <span className="absolute left-3 top-3 rounded-full bg-orange-500 px-2.5 py-1 text-xs font-bold text-white">
          타임딜
        </span>
      )}
    </div>
  )
}

function ProductCard({ product }: { product: Product }) {
  const isScheduledTimeDeal = product.timeDealStatus === 'SCHEDULED'
  const countdown = useRemainingTime(isScheduledTimeDeal ? product.startAt : product.endAt)
  return (
    <div className="group">
      <Link
        to={`${product.timeDeal ? '/time-deals' : '/products'}/${product.id}`}
        className="block"
      >
        <ProductVisual product={product} />
        <div className="pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-slate-500">{product.category}</p>
          {product.timeDeal && (
            <span className="whitespace-nowrap text-xs font-bold tabular-nums text-orange-600">
              {timeDealCountdownLabel(isScheduledTimeDeal, countdown)}
            </span>
          )}
        </div>
        <h3 className="mt-1 truncate font-semibold text-slate-900 group-hover:text-emerald-700">
          {product.name}
        </h3>
        <p className="mt-2 flex items-baseline gap-2">
          <span className="text-lg font-bold text-slate-950">{money(product.price)}</span>
          {product.originalPrice && product.originalPrice > product.price && (
            <span className="text-xs text-slate-400 line-through">{money(product.originalPrice)}</span>
          )}
        </p>
        {product.timeDeal && (
          <p
            className={
              isLowStock(product)
                ? 'mt-2 inline-flex rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-sm font-extrabold text-orange-700 shadow-sm'
                : 'mt-1 text-xs font-semibold text-slate-600'
            }
          >
            {isLowStock(product)
              ? `${product.stock.toLocaleString('ko-KR')}개 남음`
              : `남은 수량 ${product.stock.toLocaleString('ko-KR')}개`}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-500">
          {product.unit}, 원산지 {product.seller}
        </p>
        </div>
      </Link>
      {isScheduledTimeDeal && (
        <TimeDealSubscribeButton
          timeDealId={product.id}
          unavailable={isTooSoonForTimeDealNotification(product.startAt)}
        />
      )}
    </div>
  )
}

const TIME_DEAL_NOTIFICATION_MIN_LEAD_SECONDS = 15 * 60

function isTooSoonForTimeDealNotification(startAt?: string) {
  const seconds = remainingSeconds(startAt)
  return seconds !== null && seconds <= TIME_DEAL_NOTIFICATION_MIN_LEAD_SECONDS
}

function TimeDealSubscribeButton({
  timeDealId,
  unavailable = false,
}: {
  timeDealId: string
  unavailable?: boolean
}) {
  const [optimisticSubscribed, setOptimisticSubscribed] = useState<boolean | null>(null)
  const isAuthenticated = Boolean(authStorage.getAccessToken())
  const statusQuery = useTimeDealSubscriptionStatus(timeDealId, isAuthenticated && !unavailable)
  const subscription = useTimeDealSubscription()
  const isPending = subscription.subscribe.isPending || subscription.unsubscribe.isPending
  const subscribed = optimisticSubscribed ?? statusQuery.data ?? false

  const toggle = () => {
    if (!authStorage.getAccessToken()) {
      window.location.href = '/login'
      return
    }
    const mutation = subscribed ? subscription.unsubscribe : subscription.subscribe
    mutation.mutate(timeDealId, {
      onSuccess: () => setOptimisticSubscribed(!subscribed),
    })
  }

  return (
    <button
      type="button"
      disabled={unavailable || isPending || statusQuery.isPending}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        toggle()
      }}
      className={`relative mt-3 w-full rounded-xl border px-4 py-2.5 text-sm font-bold transition ${subscribed ? 'border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100' : 'border-orange-200 bg-white text-orange-600 hover:bg-orange-50'} disabled:cursor-not-allowed disabled:opacity-50`}
    >
      {unavailable && (
        <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-slate-100 text-slate-500">
          오픈 15분 전이라 알림 신청이 끝났어요
        </span>
      )}
      <span className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
        <Icon name="bell" className="h-4 w-4" />
        {isPending ? '처리 중' : isAuthenticated && statusQuery.isPending ? '확인 중' : subscribed ? '알림 신청 중, 누르면 해제' : '오픈 알림 받기'}
      </span>
    </button>
  )
}

function ProductCardSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="h-48 rounded-2xl bg-slate-200" />
      <div className="space-y-3 pt-4">
        <div className="h-3 w-16 rounded bg-slate-200" />
        <div className="h-5 w-4/5 rounded bg-slate-200" />
        <div className="h-6 w-24 rounded bg-slate-200" />
        <div className="h-3 w-32 rounded bg-slate-200" />
      </div>
    </div>
  )
}

function ProductDetailSkeleton({ timeDeal = false }: { timeDeal?: boolean }) {
  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="mb-8 flex items-center gap-3 text-sm font-semibold text-slate-500">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-emerald-600" />
        <span>
          {timeDeal ? '타임딜 상세를 불러오는 중이에요.' : '상품 상세를 불러오는 중이에요.'}
        </span>
      </div>
      <div className="grid animate-pulse gap-10 lg:grid-cols-2 lg:items-start">
        <div className="h-80 rounded-2xl bg-slate-200" />
        <div className="space-y-5">
          <div className="h-6 w-24 rounded-full bg-slate-200" />
          <div className="h-4 w-32 rounded bg-slate-200" />
          <div className="h-10 w-4/5 rounded bg-slate-200" />
          <div className="h-9 w-32 rounded bg-slate-200" />
          <div className="space-y-4 border-y border-slate-200 py-6">
            <div className="h-4 w-full rounded bg-slate-200" />
            <div className="h-4 w-full rounded bg-slate-200" />
            <div className="h-4 w-full rounded bg-slate-200" />
          </div>
          <div className="h-14 w-full rounded-xl bg-emerald-100" />
        </div>
      </div>
    </main>
  )
}

const AUTH_EVENT = 'parut:auth'

function notifyAuthChange() {
  window.dispatchEvent(new Event(AUTH_EVENT))
}

// 토큰이 바뀌면(데모 계정 전환, 로그아웃, 재발급 실패) 화면도 같이 바뀌게 한다
function useAuthState() {
  const read = () => ({ token: authStorage.getAccessToken(), role: authStorage.getRole() })
  const [state, setState] = useState(read)
  useEffect(() => {
    const update = () => setState(read())
    window.addEventListener(AUTH_EVENT, update)
    window.addEventListener('storage', update)
    window.addEventListener('focus', update)
    return () => {
      window.removeEventListener(AUTH_EVENT, update)
      window.removeEventListener('storage', update)
      window.removeEventListener('focus', update)
    }
  }, [])
  return { isAuthenticated: Boolean(state.token), role: state.role as string | null }
}

const demoRoleOptions = [
  { role: 'GUEST', label: '둘러보기', path: '/' },
  { role: 'CUSTOMER', label: '구매자', path: '/time-deals' },
  { role: 'SELLER', label: '판매자', path: '/seller/orders' },
  { role: 'ADMIN', label: '관리자', path: '/admin' },
] as const

// 데모 전용 막대. 로그인 대신 계정을 바꿔 가며 역할별 화면을 본다
function DemoBar() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { role, isAuthenticated } = useAuthState()
  const [open, setOpen] = useState(false)
  if (!isDemo) return null
  const current = isAuthenticated ? (role ?? 'GUEST') : 'GUEST'
  return (
    <div className="bg-slate-950 text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2 text-xs sm:px-8">
        <span className="font-bold text-emerald-300">데모</span>
        <div className="flex gap-1 overflow-x-auto" role="group" aria-label="데모 계정 전환">
          {demoRoleOptions.map((option) => (
            <button
              key={option.role}
              type="button"
              onClick={() => {
                switchDemoRole(option.role)
                queryClient.clear()
                notifyAuthChange()
                navigate(option.path)
              }}
              className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition ${current === option.role ? 'bg-white text-slate-950' : 'text-white/75 hover:bg-white/10'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setOpen((value) => !value)} className="ml-auto whitespace-nowrap text-white/75 underline-offset-2 hover:underline" aria-expanded={open}>
          {open ? '닫기' : '이 데모에 대해'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (!window.confirm('주문, 재고, 정산을 처음 상태로 되돌릴까요?')) return
            resetDemo()
            notifyAuthChange()
            window.location.href = '/'
          }}
          className="whitespace-nowrap text-white/75 underline-offset-2 hover:underline"
        >
          처음 상태로
        </button>
      </div>
      {open && (
        <div className="mx-auto max-w-7xl px-5 pb-4 text-xs leading-6 text-white/80 sm:px-8">
          <p>백엔드 규칙(주문 상태, 재고, 환불 기한, 정산)을 그대로 따르고, 데이터만 예시예요. 결제는 실제로 청구되지 않아요.</p>
          <ol className="mt-2 list-decimal space-y-0.5 pl-5">
            <li>구매자: 진행 중 타임딜을 주문하고 결제</li>
            <li>판매자: 주문, 배송에서 운송장을 넣어 발송 처리 (20초 뒤 배송 완료)</li>
            <li>구매자: 주문 상세에서 구매확정 또는 환불 요청</li>
            <li>관리자: 정산 대기 건 승인, 판매자 입점 승인</li>
          </ol>
        </div>
      )}
    </div>
  )
}

const mobileTabs = [
  { to: '/', label: '홈', icon: 'home' },
  { to: '/products', label: '상품', icon: 'leaf' },
  { to: '/time-deals', label: '타임딜', icon: 'clock' },
  { to: '/orders', label: '주문', icon: 'box' },
  { to: '/me', label: '마이', icon: 'user' },
] as const

// 모바일에서는 위 메뉴 대신 아래 고정 탭으로 이동한다
function MobileTabBar() {
  return (
    <nav aria-label="주요 메뉴" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul className="grid grid-cols-5">
        {mobileTabs.map((tab) => (
          <li key={tab.to}>
            <NavLink
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive ? (tab.to === '/time-deals' ? 'text-orange-600' : 'text-emerald-700') : 'text-slate-500'}`}
            >
              <Icon name={tab.icon} />
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function Header() {
  const { isAuthenticated } = useAuthState()
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <DemoBar />
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-5 sm:px-8">
        <Link to="/" className="text-xl font-black tracking-tight text-emerald-700">
          parut<span className="text-orange-500">.</span>
        </Link>
        <nav className="hidden items-center gap-5 text-sm font-medium text-slate-600 md:flex">
          <NavLink
            to="/products"
            className={({ isActive }) => (isActive ? 'text-emerald-700' : '')}
          >
            상품
          </NavLink>
          <NavLink
            to="/time-deals"
            className={({ isActive }) => (isActive ? 'text-orange-600' : '')}
          >
            타임딜
          </NavLink>
          <NavLink to="/orders" className={({ isActive }) => (isActive ? 'text-emerald-700' : '')}>
            주문 내역
          </NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <Link to="/seller" className="hidden whitespace-nowrap text-xs font-semibold text-slate-500 hover:text-emerald-700 lg:block">
            판매자 센터
          </Link>
          <Link to="/admin/login" className="hidden whitespace-nowrap text-xs font-semibold text-slate-500 hover:text-emerald-700 lg:block">
            관리자 센터
          </Link>
          {isAuthenticated ? (
            <>
              <NotificationBell />
              <Link
                to="/me"
                className="hidden whitespace-nowrap rounded-full border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 md:inline-flex"
              >
                마이페이지
              </Link>
              <button
                type="button"
                onClick={() => {
                  void logout().finally(notifyAuthChange)
                }}
                className="whitespace-nowrap rounded-full border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                로그아웃
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="whitespace-nowrap rounded-full border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
            >
              로그인
            </Link>
          )}
        </div>
      </div>
    </header>
  )
}

function notificationIsRead(notification: ApiNotification) {
  return notification.isRead ?? notification.read ?? Boolean(notification.readAt)
}

function notificationTimeDealId(notification: ApiNotification) {
  if (notification.timeDealId) return notification.timeDealId
  if (notification.type.toUpperCase().includes('TIME_DEAL')) {
    return notification.referenceId ?? notification.targetId ?? undefined
  }
  return undefined
}

function formatNotificationDate(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function NotificationBell() {
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false)
  const notificationsQuery = useNotifications(isOpen)
  const unreadQuery = useUnreadNotificationCount()
  const markRead = useMarkNotificationAsRead()
  const unreadCount = unreadQuery.data ?? 0

  useEffect(() => {
    if (!isOpen) return
    const closeOnOutsideClick = () => setIsOpen(false)
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('click', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('click', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  const handleNotificationClick = (notification: ApiNotification) => {
    if (!notificationIsRead(notification)) markRead.mutate(notification.notificationId)
    const timeDealId = notificationTimeDealId(notification)
    setIsOpen(false)
    if (timeDealId) navigate(`/time-deals/${timeDealId}`)
  }

  return (
    <div className="relative" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        aria-label="알림"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="relative rounded-full border border-slate-200 p-2 text-slate-600 transition hover:border-emerald-300 hover:text-emerald-700"
      >
        <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-orange-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>
      {isOpen && (
        <div className="absolute right-0 top-12 z-30 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-bold text-slate-900">알림</h2>
            {unreadCount > 0 && <span className="text-xs font-semibold text-orange-600">안 읽음 {unreadCount}개</span>}
          </div>
          {notificationsQuery.isPending ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">알림을 불러오는 중이에요.</p>
          ) : notificationsQuery.isError ? (
            <p className="px-4 py-8 text-center text-sm text-red-600">알림을 불러오지 못했어요.</p>
          ) : notificationsQuery.data?.length ? (
            <ul className="max-h-96 overflow-y-auto">
              {notificationsQuery.data.map((notification) => {
                const isRead = notificationIsRead(notification)
                return (
                  <li key={notification.notificationId}>
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(notification)}
                      className={`w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-emerald-50 ${isRead ? 'bg-white' : 'bg-orange-50/50'}`}
                    >
                      <div className="flex gap-2">
                        {!isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange-500" />}
                        <div className={isRead ? 'pl-4' : ''}>
                          <p className="text-sm font-semibold text-slate-900">{notification.title ?? notification.type}</p>
                          <p className="mt-1 text-xs leading-5 text-slate-600">{notification.content ?? notification.message ?? '새로운 알림이 도착했어요.'}</p>
                          {notification.createdAt && <p className="mt-1 text-[11px] text-slate-400">{formatNotificationDate(notification.createdAt)}</p>}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="px-4 py-8 text-center text-sm leading-6 text-slate-500">
              새 알림이 없어요.
              <br />
              <span className="text-xs">알림 신청한 타임딜이 오픈 10분 전이 되면 여기로 알려 드려요.</span>
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#fcfdfb] pb-16 text-slate-900 md:pb-0">
      <Header />
      {children}
      <footer className="mt-20 border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-5 py-10 text-sm text-slate-500 sm:px-8">
          <p className="font-bold text-emerald-700">parut.</p>
          <p className="mt-2">좋은 농수산물을 더 가까이, 파릇.</p>
        </div>
      </footer>
      <MobileTabBar />
    </div>
  )
}

function HomePage() {
  const timeDealQuery = useTimeDeals({ status: 'ACTIVE', size: 10 })
  const deals = timeDealQuery.data?.content.map(timeDealFromApi) ?? []
  return (
    <PublicLayout>
      <main>
        <section className="mx-auto max-w-7xl px-5 pb-12 pt-8 sm:px-8 lg:pb-16 lg:pt-12">
          <div
            className="relative aspect-[1672/941] overflow-hidden rounded-[2rem] bg-emerald-50 bg-cover bg-center shadow-sm ring-1 ring-emerald-900/5"
            style={{ backgroundImage: "url('/images/parut.png')" }}
            role="img"
            aria-label="파릇 신선식품 타임딜 서비스 소개"
          >
            <div className="absolute inset-x-0 bottom-0 flex flex-wrap justify-end gap-2 bg-gradient-to-t from-slate-950/35 to-transparent px-4 pb-4 pt-12 sm:px-6 sm:pb-6">
            <Link
              to="/products"
              className="rounded-xl bg-emerald-700/95 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-emerald-950/20 hover:bg-emerald-800"
            >
              상품 둘러보기
            </Link>
            <Link
              to="/time-deals"
              className="rounded-xl bg-white/95 px-4 py-2.5 text-sm font-bold text-orange-700 hover:bg-white"
            >
              마감 임박 타임딜
            </Link>
            </div>
          </div>
        </section>
        <section className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">진행 중 타임딜</h2>
              <p className="mt-1 text-sm text-slate-500">정해진 시간과 수량만큼만 할인해요.</p>
            </div>
            <Link to="/time-deals" className="whitespace-nowrap text-sm font-bold text-slate-500 hover:text-emerald-700">
              전체 보기 →
            </Link>
          </div>
          <div className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {timeDealQuery.isLoading ? (
              Array.from({ length: 4 }, (_, index) => <ProductCardSkeleton key={index} />)
            ) : timeDealQuery.isError ? (
              <p className="col-span-full rounded-2xl bg-red-50 px-5 py-12 text-center text-sm text-red-700">
                타임딜을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
              </p>
            ) : deals.length > 0 ? (
              deals.map((product) => <ProductCard key={product.id} product={product} />)
            ) : (
              <div className="col-span-full rounded-2xl bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">
                <p>지금 진행 중인 타임딜이 없어요.</p>
                <Link to="/time-deals?status=SCHEDULED" className="mt-3 inline-block font-bold text-orange-600">
                  오픈 예정 타임딜 보기
                </Link>
              </div>
            )}
          </div>
        </section>
      </main>
    </PublicLayout>
  )
}

function ProductsPage({ timeDeals = false }: { timeDeals?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [category, setCategory] = useState('전체')
  const [timeDealStatus, setTimeDealStatus] = useState<TimeDealListStatus>(() => {
    return searchParams.get('status') === 'SCHEDULED' ? 'SCHEDULED' : 'ACTIVE'
  })
  const [keywordInput, setKeywordInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const categories = ['전체', '채소', '과일', '곡물']
  const [pageSize, setPageSize] = useState(12)
  const productQuery = useProducts(
    {
      keyword: keyword || undefined,
      category: category === '전체' ? undefined : categoryMap[category],
      size: pageSize,
    },
    !timeDeals,
  )
  const timeDealQuery = useTimeDeals({ status: timeDealStatus, size: pageSize }, timeDeals)
  const loadedCount = (timeDeals ? timeDealQuery.data?.content.length : productQuery.data?.content.length) ?? 0
  const canLoadMore = loadedCount >= pageSize && pageSize < 48
  const isLoading = timeDeals ? timeDealQuery.isLoading : productQuery.isLoading
  const source = timeDeals
    ? (timeDealQuery.data?.content.map(timeDealFromApi) ?? [])
    : (productQuery.data?.content.map(productFromApi) ?? [])
  const filtered =
    !timeDeals && category !== '전체'
      ? source.filter((product) => product.category === category)
      : source
  return (
    <PublicLayout>
      <main className="mx-auto max-w-7xl px-5 py-12 sm:px-8">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              {timeDeals ? '타임딜' : '상품'}
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              {timeDeals
                ? '정해진 시간과 수량만큼만 할인해요. 1인 구매 수량이 정해져 있어요.'
                : '농가에서 바로 보내는 상품이에요.'}
            </p>
            {!timeDeals && (
              <form
                className="mt-5 flex max-w-xl gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  setKeyword(keywordInput.trim())
                }}
              >
                <input
                  value={keywordInput}
                  onChange={(event) => setKeywordInput(event.target.value)}
                  aria-label="상품 검색"
                  type="search"
                  placeholder="상품명 검색"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800"
                >
                  검색
                </button>
              </form>
            )}
          </div>
          {timeDeals ? (
            <div className="flex flex-wrap gap-2" aria-label="타임딜 상태 필터">
              {([
                ['ACTIVE', '진행 중'],
                ['SCHEDULED', '오픈 예정'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setTimeDealStatus(value)
                    setPageSize(12)
                    setSearchParams({ status: value }, { replace: true })
                  }}
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition ${timeDealStatus === value ? 'bg-orange-500 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-orange-300'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => { setCategory(item); setPageSize(12) }}
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition ${category === item ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-emerald-300'}`}
                >
                  {item}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="mt-10 grid gap-x-5 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {isLoading ? (
            Array.from({ length: 8 }, (_, index) => <ProductCardSkeleton key={index} />)
          ) : (timeDeals ? timeDealQuery.isError : productQuery.isError) ? (
            <p className="col-span-full rounded-2xl bg-red-50 px-5 py-16 text-center text-sm text-red-700">
              목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
            </p>
          ) : filtered.length > 0 ? (
            filtered.map((product) => <ProductCard key={product.id} product={product} />)
          ) : (
            <div className="col-span-full rounded-2xl bg-slate-50 px-5 py-16 text-center text-sm text-slate-500">
              <p>
                {timeDeals
                  ? timeDealStatus === 'SCHEDULED'
                    ? '오픈 예정인 타임딜이 없어요.'
                    : '지금 진행 중인 타임딜이 없어요.'
                  : keyword || category !== '전체'
                    ? '조건에 맞는 상품이 없어요.'
                    : '판매 중인 상품이 없어요.'}
              </p>
              {!timeDeals && (keyword || category !== '전체') && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyword('')
                    setKeywordInput('')
                    setCategory('전체')
                  }}
                  className="mt-3 font-bold text-emerald-700"
                >
                  검색 조건 지우기
                </button>
              )}
            </div>
          )}
        </div>
        {!isLoading && canLoadMore && (
          <div className="mt-10 text-center">
            <button type="button" onClick={() => setPageSize((current) => current + 12)} className="rounded-xl bg-white px-6 py-3 text-sm font-bold text-slate-700 ring-1 ring-slate-200 hover:ring-emerald-300">
              더 보기
            </button>
          </div>
        )}
      </main>
    </PublicLayout>
  )
}

function ProductDetailPage({ timeDeal = false }: { timeDeal?: boolean }) {
  const { productId } = useParams()
  const navigate = useNavigate()
  const productQuery = useProduct(productId, !timeDeal)
  const timeDealQuery = useTimeDeal(productId, timeDeal)
  const product = timeDeal
    ? timeDealQuery.data
      ? timeDealFromApi(timeDealQuery.data)
      : null
    : productQuery.data
      ? productFromApi(productQuery.data)
      : null
  const [quantity, setQuantity] = useState(1)
  const isScheduledTimeDeal = product?.timeDealStatus === 'SCHEDULED'
  const countdown = useRemainingTime(
    isScheduledTimeDeal ? product?.startAt : product?.endAt,
  )
  const isAuthenticated = Boolean(authStorage.getAccessToken())
  const isLoading = productQuery.isLoading || timeDealQuery.isLoading
  const isError = productQuery.isError || timeDealQuery.isError
  // 품절, 종료, 중지된 상품은 주문 버튼을 막는다
  const unavailableReason = !product
    ? null
    : isScheduledTimeDeal
      ? '오픈 전'
      : product.timeDeal && (product.timeDealStatus === 'ENDED' || product.timeDealStatus === 'STOPPED' || countdown.done)
        ? '판매 종료'
        : product.stock <= 0
          ? '품절'
          : null
  const maxQuantity = Math.max(1, Math.min(product?.stock ?? 1, product?.maxPurchaseQuantity ?? Number.POSITIVE_INFINITY))
  if (!product && isLoading) {
    return (
      <PublicLayout>
        <ProductDetailSkeleton timeDeal={timeDeal} />
      </PublicLayout>
    )
  }
  if (!product && isError) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-6xl px-5 py-24 text-center sm:px-8">
          <p className="text-sm text-slate-500">상품 정보를 불러오지 못했어요. 판매가 끝났거나 없는 상품일 수 있어요.</p>
          <Link
            to={timeDeal ? '/time-deals' : '/products'}
            className="mt-5 inline-block font-bold text-emerald-700"
          >
            목록으로 돌아가기
          </Link>
        </main>
      </PublicLayout>
    )
  }
  if (!product) return null
  return (
    <PublicLayout>
      <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
        <Link
          to={timeDeal ? '/time-deals' : '/products'}
          className="text-sm font-semibold text-slate-500 hover:text-emerald-700"
        >
          ← 상품 목록
        </Link>
        <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:items-start">
          <ProductVisual product={product} large />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={unavailableReason ? (isScheduledTimeDeal ? 'orange' : 'red') : 'green'}>
                {isScheduledTimeDeal ? '오픈 예정' : unavailableReason ?? '판매 중'}
              </StatusBadge>
              {product.timeDeal && <StatusBadge tone="orange">타임딜</StatusBadge>}
              {isLowStock(product) && <StatusBadge tone="orange">{`${product.stock.toLocaleString('ko-KR')}개 남음`}</StatusBadge>}
            </div>
            <p className="mt-5 text-sm text-slate-500">
              {product.category}, 원산지 {product.seller}
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              {product.name}
            </h1>
            <p className="mt-5 flex items-baseline gap-3">
              {product.discountRate ? <span className="text-2xl font-black text-orange-600">{product.discountRate}%</span> : null}
              <span className="text-3xl font-black text-slate-950">{money(product.price)}</span>
            </p>
            {product.originalPrice && (
              <p className="mt-1 text-sm text-slate-400 line-through">
                {money(product.originalPrice)}
              </p>
            )}
            <dl className="mt-8 space-y-3 border-y border-slate-200 py-5 text-sm text-slate-600">
              <div className="flex justify-between gap-4">
                <dt>{product.timeDeal ? '상품 등급' : '판매 단위'}</dt>
                <dd className="font-bold text-slate-900">{product.unit}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>남은 수량</dt>
                <dd className="font-bold text-slate-900">{product.stock.toLocaleString('ko-KR')}개</dd>
              </div>
              {product.maxPurchaseQuantity ? (
                <div className="flex justify-between gap-4">
                  <dt>1인 구매 한도</dt>
                  <dd className="font-bold text-slate-900">{product.maxPurchaseQuantity.toLocaleString('ko-KR')}개</dd>
                </div>
              ) : null}
              {product.timeDeal && (
                <div className="flex justify-between gap-4">
                  <dt>{isScheduledTimeDeal ? '오픈' : '마감'}</dt>
                  <dd className="font-bold tabular-nums text-orange-600">{timeDealCountdownLabel(isScheduledTimeDeal, countdown)}</dd>
                </div>
              )}
            </dl>
            <div className="mt-6 flex items-center justify-between rounded-xl bg-slate-50 p-3">
              <span className="text-sm font-semibold text-slate-700">수량</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label="수량 줄이기"
                  disabled={Boolean(unavailableReason) || quantity <= 1}
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="h-8 w-8 rounded-lg bg-white text-lg ring-1 ring-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  −
                </button>
                <span className="w-6 text-center font-bold tabular-nums" aria-live="polite">{quantity}</span>
                <button
                  type="button"
                  aria-label="수량 늘리기"
                  disabled={Boolean(unavailableReason) || quantity >= maxQuantity}
                  onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
                  className="h-8 w-8 rounded-lg bg-white text-lg ring-1 ring-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>
            {isScheduledTimeDeal && (
              <TimeDealSubscribeButton
                timeDealId={product.id}
                unavailable={isTooSoonForTimeDealNotification(product.startAt)}
              />
            )}
            <button
              type="button"
              disabled={Boolean(unavailableReason)}
              onClick={() => {
                if (!isAuthenticated) {
                  navigate('/login')
                  return
                }
                navigate('/checkout', {
                  state: {
                    productId: product.productId ?? product.id,
                    timeDealId: timeDeal ? product.id : undefined,
                    timeDeal,
                    quantity,
                  },
                })
              }}
              className="mt-5 w-full rounded-xl bg-emerald-700 px-5 py-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 disabled:hover:bg-slate-300"
            >
              {isScheduledTimeDeal
                ? '오픈 후 구매할 수 있어요'
                : unavailableReason
                  ? `${unavailableReason}된 상품이에요`
                  : isAuthenticated
                    ? `${money(product.price * quantity)} 주문하기`
                    : '로그인하고 주문하기'}
            </button>
          </div>
        </div>
      </main>
    </PublicLayout>
  )
}

function OrdersPage() {
  const role = authStorage.getRole()
  const notCustomer = role === 'SELLER' || role === 'ADMIN' || role === 'PENDING_SELLER'
  const isAuthenticated = Boolean(authStorage.getAccessToken())
  const ordersQuery = useOrders(isAuthenticated && !notCustomer)
  const orders = ordersQuery.data?.content.reduce<
    Array<{
      id: string
      orderNo: string
      date: string
      product: string
      itemCount: number
      amount: number
      status: string
      tone: 'green' | 'orange' | 'blue' | 'red' | 'slate'
      groups: string[]
    }>
  >((grouped, item) => {
    const order = grouped.find((current) => current.id === item.orderId)
    const status = orderItemStatus(item.itemStatus, item.groupStatus, item.orderStatus)
    const itemAmount = item.itemStatus === 'CANCELED' ? 0 : item.unitPrice * item.quantity
    // 배송비는 판매자(배송 묶음)마다 3,000원. 백엔드 OrderService와 같은 값
    const addGroup = (target: { groups: string[]; amount: number }) => {
      if (item.groupStatus !== 'CANCELED' && !target.groups.includes(item.deliveryGroupId)) {
        target.groups.push(item.deliveryGroupId)
        target.amount += DELIVERY_FEE_PER_SELLER
      }
    }

    if (order) {
      order.itemCount += 1
      order.amount += itemAmount
      addGroup(order)
      return grouped
    }

    const next = {
      id: item.orderId,
      orderNo: item.orderNo,
      date: new Date(item.orderedAt).toLocaleDateString('ko-KR'),
      product: item.productName,
      itemCount: 1,
      amount: itemAmount,
      status: status.label,
      tone: status.tone,
      groups: [] as string[],
    }
    addGroup(next)
    grouped.push(next)
    return grouped
  }, []) ?? []

  return (
    <PublicLayout>
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <h1 className="text-3xl font-black tracking-tight text-slate-950">주문 내역</h1>
        {isAuthenticated && notCustomer ? (
          <p className="mt-8 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
            주문 내역은 구매자 계정에서 볼 수 있어요. {role === 'ADMIN' ? '전체 배송과 환불은 관리자 화면에서 확인해 주세요.' : '내 상품 주문은 판매자 센터에서 확인해 주세요.'}
          </p>
        ) : isAuthenticated ? (
          ordersQuery.isPending ? (
            <OrderListSkeleton />
          ) : ordersQuery.isError ? (
            <div className="mt-8 rounded-2xl border border-red-200 bg-red-50 px-6 py-12 text-center text-sm text-red-700">
              주문 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
            </div>
          ) : orders.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
              <Icon name="box" className="mx-auto h-10 w-10 text-slate-400" />
              <h2 className="mt-5 text-xl font-black text-slate-950">아직 주문이 없어요</h2>
              <Link
                to="/products"
                className="mt-7 inline-flex rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800"
              >
                상품 보러 가기
              </Link>
            </div>
          ) : (
            <div className="mt-8 space-y-4">
              {orders.map((order) => (
              <Link
                to={`/orders/${order.id}`}
                key={order.id}
                className="block rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-emerald-300 hover:shadow-sm sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">
                      {order.date}, 주문번호 {order.orderNo}
                    </p>
                    <p className="mt-2 font-bold text-slate-950">
                      {order.product}
                      {order.itemCount > 1 ? ` 외 ${order.itemCount - 1}건` : ''}
                    </p>
                  </div>
                  <StatusBadge tone={order.tone}>{order.status}</StatusBadge>
                </div>
                <div className="mt-5 flex justify-between border-t border-slate-100 pt-4 text-sm">
                  <span className="text-slate-500">결제 금액 (배송비 포함)</span>
                  <strong>{money(order.amount)}</strong>
                </div>
              </Link>
              ))}
            </div>
          )
        ) : (
          <LoginRequired message="로그인하면 주문 내역을 볼 수 있어요." />
        )}
      </main>
    </PublicLayout>
  )
}

const DELIVERY_FEE_PER_SELLER = 3_000

type OrderItemStatusValue = 'ORDERED' | 'CANCELED' | 'REFUND_REQUESTED' | 'REFUNDED' | 'CONFIRMED'
type GroupStatusValue = 'PENDING' | 'PREPARING' | 'SHIPPED' | 'DELIVERED' | 'CANCELED'

// 주문 상품 하나의 상태를 화면 문구로. 상품 상태가 먼저, 그다음 배송 상태
function orderItemStatus(itemStatus: OrderItemStatusValue, groupStatus: GroupStatusValue, orderStatus?: string) {
  if (itemStatus === 'CANCELED') return { label: '주문 취소', tone: 'red' as const }
  if (itemStatus === 'REFUNDED') return { label: '환불 완료', tone: 'red' as const }
  if (itemStatus === 'REFUND_REQUESTED') return { label: '환불 요청', tone: 'orange' as const }
  if (itemStatus === 'CONFIRMED') return { label: '구매확정', tone: 'green' as const }
  if (orderStatus && orderStatus !== 'PAID') return { label: '결제 대기', tone: 'slate' as const }
  if (groupStatus === 'DELIVERED') return { label: '배송 완료', tone: 'green' as const }
  if (groupStatus === 'SHIPPED') return { label: '배송 중', tone: 'blue' as const }
  return { label: '상품 준비 중', tone: 'orange' as const }
}

function LoginRequired({ message }: { message: string }) {
  return (
    <div className="mt-8 rounded-2xl border border-emerald-100 bg-emerald-50 px-6 py-16 text-center">
      <Icon name="user" className="mx-auto h-10 w-10 text-emerald-700" />
      <p className="mt-5 text-sm leading-6 text-slate-600">{message}</p>
      <Link to="/login" className="mt-6 inline-flex rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800">
        로그인
      </Link>
    </div>
  )
}

function OrderListSkeleton() {
  return (
    <div className="mt-8 space-y-4" aria-label="주문 내역을 불러오는 중이에요.">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-4">
            <div className="w-full space-y-3">
              <div className="h-3 w-40 rounded bg-slate-200" />
              <div className="h-5 w-64 max-w-full rounded bg-slate-200" />
            </div>
            <div className="h-6 w-24 rounded-full bg-slate-200" />
          </div>
          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="ml-auto h-5 w-24 rounded bg-slate-200" />
          </div>
        </div>
      ))}
    </div>
  )
}

const REFUND_WINDOW_DAYS = 7

function daysLeft(from: string | null | undefined, days: number) {
  if (!from) return null
  const end = new Date(from).getTime() + days * 86_400_000
  const left = Math.ceil((end - Date.now()) / 86_400_000)
  return Number.isNaN(left) ? null : left
}

function OrderStepper({ status }: { status: GroupStatusValue }) {
  const steps = ['상품 준비', '배송 중', '배송 완료'] as const
  const current = status === 'DELIVERED' ? 2 : status === 'SHIPPED' ? 1 : 0
  if (status === 'CANCELED' || status === 'PENDING') return null
  return (
    <ol className="grid grid-cols-3 gap-2 text-center text-xs" aria-label="배송 단계">
      {steps.map((step, index) => (
        <li key={step} aria-current={index === current ? 'step' : undefined}>
          <div className={`mx-auto h-1.5 rounded-full ${index <= current ? 'bg-emerald-600' : 'bg-slate-200'}`} />
          <p className={`mt-2 ${index <= current ? 'font-semibold text-emerald-700' : 'text-slate-400'}`}>{step}</p>
        </li>
      ))}
    </ol>
  )
}

function RefundForm({ orderItemId, onDone }: { orderItemId: string; onDone: () => void }) {
  const refundMutation = useRequestRefund()
  const [reason, setReason] = useState('')
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!reason.trim()) return
        refundMutation.mutate({ orderItemId, reason: reason.trim() }, { onSuccess: onDone })
      }}
    >
      <label className="block text-xs font-semibold text-slate-600" htmlFor={`refund-${orderItemId}`}>
        환불 사유
      </label>
      <textarea
        id={`refund-${orderItemId}`}
        value={reason}
        onChange={(event) => setReason(event.target.value.slice(0, 500))}
        rows={3}
        required
        placeholder="예: 받은 상품 일부가 상했어요"
        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
      />
      <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
        <span>{reason.length}/500</span>
        <button type="submit" disabled={!reason.trim() || refundMutation.isPending} className="rounded-lg bg-slate-950 px-4 py-2 text-xs font-bold text-white disabled:opacity-40">
          {refundMutation.isPending ? '요청 중' : '환불 요청'}
        </button>
      </div>
      {refundMutation.isError && <p className="text-xs text-red-600">{errorMessage(refundMutation.error, '환불 요청에 실패했어요. 잠시 후 다시 시도해 주세요.')}</p>}
    </form>
  )
}

function OrderDetailPage() {
  const { orderId } = useParams()
  const { isAuthenticated } = useAuthState()
  const orderQuery = useOrder(orderId)
  const cancelRefundMutation = useCancelRefund()
  const confirmOrderItemMutation = useConfirmOrderItem()
  const cancelOrderMutation = useCancelOrder()
  const deliveriesQuery = useDeliveries({ orderId }, Boolean(orderId))
  const refundsQuery = useRefunds(Boolean(orderId))
  const [refundingItemId, setRefundingItemId] = useState<string | null>(null)
  const order = orderQuery.data

  if (!isAuthenticated) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-12">
          <LoginRequired message="로그인하면 주문 상세를 볼 수 있어요." />
        </main>
      </PublicLayout>
    )
  }

  if (orderQuery.isPending) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
          <OrderListSkeleton />
        </main>
      </PublicLayout>
    )
  }

  if (orderQuery.isError || !order) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-28 text-center">
          <Icon name="box" className="mx-auto h-10 w-10 text-slate-400" />
          <h1 className="mt-6 text-2xl font-black text-slate-950">주문을 찾을 수 없어요</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">{errorMessage(orderQuery.error, '주문번호를 다시 확인해 주세요.')}</p>
          <Link to="/orders" className="mt-7 inline-flex rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">
            주문 내역으로
          </Link>
        </main>
      </PublicLayout>
    )
  }

  const deliveries = deliveriesQuery.data?.content ?? []
  const refunds = refundsQuery.data?.content ?? []
  const cancelableItemIds = order.deliveryGroups.flatMap((group) =>
    group.items.filter((item) => item.cancelable).map((item) => item.orderItemId),
  )
  const isPaid = order.orderStatus === 'PAID'
  const lastCancel = order.cancels.at(-1)

  return (
    <PublicLayout>
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <Link to="/orders" className="text-sm font-semibold text-slate-500 hover:text-emerald-700">
          ← 주문 내역
        </Link>
        <div className="mt-6">
          <p className="text-sm text-slate-500">{formatApplicationDate(order.orderedAt)} 주문</p>
          <h1 className="mt-1 break-all text-2xl font-black text-slate-950 sm:text-3xl">주문번호 {order.orderNo}</h1>
        </div>
        {lastCancel && (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
            <p className="font-bold">취소된 상품이 있어요.</p>
            <p className="mt-1 text-xs text-rose-700">
              취소 금액 {money(order.canceledAmount)}, {formatApplicationDate(lastCancel.canceledAt)} 처리
            </p>
          </div>
        )}
        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_320px] lg:items-start">
          <div className="space-y-5">
            {order.deliveryGroups.map((group, groupIndex) => {
              const delivery = deliveries.find((item) => item.deliveryGroupId === group.deliveryGroupId)
              const refundDaysLeft = daysLeft(delivery?.deliveredAt, REFUND_WINDOW_DAYS)
              return (
                <section key={group.deliveryGroupId} className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-bold">
                      {order.deliveryGroups.length > 1 ? `배송 ${groupIndex + 1}` : '주문 상품'}
                    </h2>
                    {delivery?.trackingNumber && (
                      <span className="text-xs text-slate-500">운송장 {delivery.trackingNumber}</span>
                    )}
                  </div>
                  {isPaid && (
                    <div className="mt-5">
                      <OrderStepper status={group.groupStatus} />
                    </div>
                  )}
                  <ul className="mt-5 divide-y divide-slate-100">
                    {group.items.map((item) => {
                      const status = orderItemStatus(item.itemStatus, group.groupStatus, order.orderStatus)
                      const refund = refunds.find((current) => current.orderItemId === item.orderItemId && current.status === 'REQUESTED')
                      const lastRefund = refunds.filter((current) => current.orderItemId === item.orderItemId).at(-1)
                      const canConfirm = item.itemStatus === 'ORDERED' && group.groupStatus === 'DELIVERED'
                      const canRefund = canConfirm && item.refundable && !refund && (refundDaysLeft ?? 0) > 0
                      return (
                        <li key={item.orderItemId} className="py-4 first:pt-0 last:pb-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-bold text-slate-950">{item.productName}</p>
                              <p className="mt-1 text-sm text-slate-500">
                                {money(item.unitPrice)} × {item.quantity.toLocaleString('ko-KR')}개
                              </p>
                            </div>
                            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                          </div>
                          {lastRefund?.status === 'REJECTED' && (
                            <p className="mt-2 text-xs text-rose-700">환불이 거절됐어요. 사유: {lastRefund.rejectionReason ?? '-'}</p>
                          )}
                          {(canConfirm || refund) && (
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              {canConfirm && (
                                <button
                                  type="button"
                                  disabled={confirmOrderItemMutation.isPending}
                                  onClick={() => orderId && confirmOrderItemMutation.mutate({ orderId, orderItemId: item.orderItemId })}
                                  className="rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                                >
                                  구매확정
                                </button>
                              )}
                              {canRefund && refundingItemId !== item.orderItemId && (
                                <button type="button" onClick={() => setRefundingItemId(item.orderItemId)} className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700">
                                  환불 요청
                                </button>
                              )}
                              {refund && (
                                <button
                                  type="button"
                                  disabled={cancelRefundMutation.isPending}
                                  onClick={() => cancelRefundMutation.mutate(refund.refundId)}
                                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
                                >
                                  환불 요청 취소
                                </button>
                              )}
                              {canConfirm && refundDaysLeft !== null && (
                                <span className="text-xs text-slate-500">
                                  {refundDaysLeft > 0 ? `환불 요청은 ${refundDaysLeft}일 남았어요` : '환불 요청 기간(배송 완료 후 7일)이 지났어요'}
                                </span>
                              )}
                            </div>
                          )}
                          {refundingItemId === item.orderItemId && (
                            <RefundForm orderItemId={item.orderItemId} onDone={() => setRefundingItemId(null)} />
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
            {confirmOrderItemMutation.isError && (
              <p className="text-sm text-red-600">{errorMessage(confirmOrderItemMutation.error, '구매확정에 실패했어요. 잠시 후 다시 시도해 주세요.')}</p>
            )}
            {cancelRefundMutation.isError && (
              <p className="text-sm text-red-600">{errorMessage(cancelRefundMutation.error, '환불 요청을 취소하지 못했어요.')}</p>
            )}
          </div>
          <aside className="rounded-2xl bg-slate-950 p-6 text-white">
            <h2 className="font-bold">결제 금액</h2>
            <dl className="mt-5 space-y-3 text-sm text-slate-300">
              <div className="flex justify-between">
                <dt>상품 금액</dt>
                <dd>{money(order.totalProductAmount)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>배송비</dt>
                <dd>{money(order.totalDeliveryFee)}</dd>
              </div>
              {order.canceledAmount > 0 && (
                <div className="flex justify-between text-rose-300">
                  <dt>취소, 환불</dt>
                  <dd>−{money(order.canceledAmount)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-white/10 pt-3 text-base font-bold text-white">
                <dt>총 결제</dt>
                <dd>{money(order.totalPaymentAmount)}</dd>
              </div>
            </dl>
            <dl className="mt-6 space-y-1 border-t border-white/10 pt-4 text-xs text-slate-400">
              <div>
                <dt className="inline">받는 분 </dt>
                <dd className="inline text-slate-200">{order.recipient.recipientName}</dd>
              </div>
              <div>
                <dt className="inline">주소 </dt>
                <dd className="inline text-slate-200">{order.recipient.addressBase} {order.recipient.addressDetail}</dd>
              </div>
            </dl>
            {cancelableItemIds.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={cancelOrderMutation.isPending}
                  onClick={() => {
                    if (!orderId) return
                    if (!window.confirm('발송 전 상품을 모두 취소할까요? 결제한 금액은 환불돼요.')) return
                    cancelOrderMutation.mutate({ orderId, orderItemIds: cancelableItemIds })
                  }}
                  className="mt-6 w-full rounded-xl border border-rose-300/60 px-4 py-3 text-sm font-bold text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {cancelOrderMutation.isPending ? '취소하는 중' : '주문 취소'}
                </button>
                <p className="mt-2 text-xs text-slate-400">발송 전까지만 취소할 수 있어요. 발송 뒤에는 배송 완료 후 환불을 요청해 주세요.</p>
              </>
            )}
            {cancelOrderMutation.isError && (
              <p className="mt-3 text-xs text-rose-300">{errorMessage(cancelOrderMutation.error, '주문을 취소하지 못했어요. 잠시 후 다시 시도해 주세요.')}</p>
            )}
          </aside>
        </div>
      </main>
    </PublicLayout>
  )
}

function CheckoutPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const orderMutation = useCreateOrder()
  const timeDealOrderMutation = useCreateTimeDealOrder()
  const paymentMutation = usePreparePayment()
  const locationState = location.state as CheckoutState | null
  const state = locationState ?? readCheckoutDraft()
  const isTimeDeal = Boolean(state?.timeDeal)
  const isAuthenticated = Boolean(authStorage.getAccessToken())
  const productQuery = useProduct(state?.productId, !isTimeDeal)
  const timeDealQuery = useTimeDeal(state?.timeDealId, isTimeDeal)
  const userQuery = useMyInfo(isAuthenticated)
  const addressesQuery = useAddresses(isAuthenticated)
  const createAddressMutation = useCreateAddress()
  const product = isTimeDeal
    ? timeDealQuery.data
      ? timeDealFromApi(timeDealQuery.data)
      : null
    : productQuery.data
      ? productFromApi(productQuery.data)
      : null
  const quantity = state?.quantity ?? 1
  // 받는 분 정보는 브라우저에 남기지 않는다. 저장된 기본 배송지를 먼저 채운다
  const [recipient, setRecipient] = useState<Recipient>({
    recipientName: '',
    recipientPhone: '',
    zipCode: '',
    addressBase: '',
    addressDetail: '',
    deliveryRequest: '',
  })
  const [validationError, setValidationError] = useState<string | null>(null)
  const [paymentProcessing, setPaymentProcessing] = useState(false)
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null)
  const effectiveRecipient = {
    ...recipient,
    recipientName: recipient.recipientName || userQuery.data?.name || '',
  }
  const savedAddresses = addressesQuery.data ?? []

  function applySavedAddress(address: (typeof savedAddresses)[number]) {
    setSelectedAddressId(address.addressId)
    setRecipient((current) => ({
      ...current,
      recipientName: address.recipientName ?? '',
      recipientPhone: address.recipientPhone ?? '',
      zipCode: address.zipCode ?? '',
      addressBase: address.addressBase ?? '',
      addressDetail: address.addressDetail ?? '',
    }))
  }

  function saveCurrentAddress() {
    createAddressMutation.mutate({
      addressName: `배송지 ${savedAddresses.length + 1}`,
      recipientName: effectiveRecipient.recipientName,
      recipientPhone: effectiveRecipient.recipientPhone,
      zipCode: effectiveRecipient.zipCode,
      addressBase: effectiveRecipient.addressBase,
      addressDetail: effectiveRecipient.addressDetail,
      defaultAddress: savedAddresses.length === 0,
    })
  }

  useEffect(() => {
    if (locationState) {
      sessionStorage.setItem(checkoutDraftKey, JSON.stringify(locationState))
    }
  }, [locationState])

  useEffect(() => {
    localStorage.removeItem('parut.checkout.recipient')
  }, [])

  // 기본 배송지가 있으면 처음 한 번 채운다
  const defaultAddress = savedAddresses.find((address) => address.defaultAddress) ?? savedAddresses[0]
  useEffect(() => {
    if (defaultAddress && selectedAddressId === null && !recipient.addressBase) applySavedAddress(defaultAddress)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultAddress?.addressId])

  // 백엔드 검증과 같은 필수값: 받는 분, 연락처, 우편번호, 기본 주소
  function validateRecipient() {
    if (!effectiveRecipient.recipientName.trim()) return '받는 분을 입력해 주세요.'
    if (!/^0\d{1,2}-?\d{3,4}-?\d{4}$/.test(effectiveRecipient.recipientPhone.trim())) return '연락처를 010-1234-5678 형식으로 입력해 주세요.'
    if (!effectiveRecipient.zipCode.trim()) return '우편번호를 입력해 주세요.'
    if (!effectiveRecipient.addressBase.trim()) return '기본 주소를 입력해 주세요.'
    return null
  }

  async function submitOrder() {
    if (!product) return
    setValidationError(null)
    const invalid = validateRecipient()
    if (invalid) {
      setValidationError(invalid)
      return
    }
    // 결제 키를 먼저 확인해야 결제창을 못 열 때 주문만 남지 않는다
    const customerKey = userQuery.data?.id
    if (!customerKey) {
      setValidationError('회원 정보를 확인하지 못했어요. 다시 로그인해 주세요.')
      return
    }

    let created: { orderId: string }
    let paymentReady: Awaited<ReturnType<typeof paymentMutation.mutateAsync>>
    try {
      created = isTimeDeal
        ? await timeDealOrderMutation.mutateAsync({
            timeDealId: product.id,
            quantity,
            recipient: effectiveRecipient,
          })
        : await orderMutation.mutateAsync({
            items: [{ productId: product.productId ?? product.id, quantity }],
            recipient: effectiveRecipient,
          })
      paymentReady = await paymentMutation.mutateAsync({
        orderId: created.orderId,
        paymentMethod: 'TOSS_PAY',
      })
    } catch (error) {
      setValidationError(errorMessage(error, '주문을 만들지 못했어요. 잠시 후 다시 시도해 주세요.'))
      return
    }

    sessionStorage.setItem(pendingPaymentOrderKey, created.orderId)

    // 데모 모드: 실제 결제창 대신 결제 승인 화면으로 바로 넘긴다
    if (isDemo) {
      const params = new URLSearchParams({
        paymentKey: `demo-${created.orderId}`,
        orderId: paymentReady.tossOrderId,
        amount: String(paymentReady.amount),
      })
      navigate(`/payment/success?${params.toString()}`)
      return
    }

    setPaymentProcessing(true)
    try {
      const widgets = await getTossWidgets(customerKey)
      await widgets.setAmount({
        currency: 'KRW',
        value: paymentReady.amount,
      })
      const paymentWindow = await widgets.renderPaymentWindow()
      paymentWindow.on('paymentRequest', async () => {
        try {
          await widgets.requestPayment({
            orderId: paymentReady.tossOrderId,
            orderName: paymentReady.orderName,
            customerName: paymentReady.customerName ?? userQuery.data?.name ?? '고객',
            successUrl: paymentReady.successUrl,
            failUrl: paymentReady.failUrl,
          })
        } catch {
          setValidationError('결제 요청에 실패했어요. 잠시 후 다시 시도해 주세요.')
        }
      })
      paymentWindow.on('cancel', async () => {
        try {
          await cancelUnpaidOrder(created.orderId)
          sessionStorage.removeItem(pendingPaymentOrderKey)
          setValidationError('결제를 취소해서 주문과 재고 예약도 풀었어요.')
        } catch {
          setValidationError('결제는 취소됐지만 주문은 남아 있어요. 주문 내역에서 취소해 주세요.')
        }
      })
      setPaymentProcessing(false)
    } catch {
      setPaymentProcessing(false)
      setValidationError('결제창을 열지 못했어요. 잠시 후 다시 시도해 주세요.')
    }
  }

  if (!isAuthenticated) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-12">
          <LoginRequired message="로그인하면 주문할 수 있어요." />
        </main>
      </PublicLayout>
    )
  }

  const isProductLoading = productQuery.isLoading || timeDealQuery.isLoading
  if (isProductLoading) {
    return (
      <PublicLayout>
        <ProductDetailSkeleton timeDeal={isTimeDeal} />
      </PublicLayout>
    )
  }
  if (!product) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-28 text-center">
          <h1 className="text-2xl font-black text-slate-950">주문할 상품을 찾을 수 없어요</h1>
          <Link
            to={isTimeDeal ? '/time-deals' : '/products'}
            className="mt-7 inline-flex font-bold text-emerald-700"
          >
            목록으로
          </Link>
        </main>
      </PublicLayout>
    )
  }

  const productAmount = product.price * quantity
  const totalAmount = productAmount + DELIVERY_FEE_PER_SELLER
  const orderPending =
    orderMutation.isPending ||
    timeDealOrderMutation.isPending ||
    paymentMutation.isPending ||
    paymentProcessing
  const checkoutDataLoading = userQuery.isPending || addressesQuery.isPending

  if (paymentProcessing)
    return (
      <PublicLayout>
        <main className="mx-auto flex max-w-xl flex-col items-center px-5 py-28 text-center">
          <div className="h-14 w-14 animate-spin rounded-full border-4 border-emerald-100 border-t-emerald-700" />
          <h1 className="mt-7 text-2xl font-black">결제창을 여는 중이에요</h1>
        </main>
      </PublicLayout>
    )
  return (
    <PublicLayout>
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <h1 className="text-3xl font-black">주문하기</h1>
        <div className="mt-8 grid gap-5 lg:grid-cols-[1fr_320px]">
          <section className="space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="font-bold">주문 상품</h2>
              <div className="mt-5 flex items-center gap-4">
                <div className="w-24 shrink-0">
                  <ProductVisual product={product} compact showTimeDealBadge={false} />
                </div>
                <div>
                  <p className="font-bold">{product.name}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    {product.unit}, {quantity.toLocaleString('ko-KR')}개
                  </p>
                </div>
                <strong className="ml-auto">{money(productAmount)}</strong>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="font-bold">배송 정보</h2>
              {checkoutDataLoading && (
                <div className="mt-5 animate-pulse space-y-2" aria-label="배송지 불러오는 중">
                  <div className="h-3 w-24 rounded bg-slate-200" />
                  <div className="h-16 rounded-xl bg-slate-100" />
                </div>
              )}
              {!checkoutDataLoading && savedAddresses.length > 0 && (
                <div className="mt-5 space-y-2">
                  <p className="text-xs font-semibold text-slate-500">저장된 배송지</p>
                  {savedAddresses.map((address) => (
                    <button
                      key={address.addressId}
                      type="button"
                      disabled={orderPending}
                      onClick={() => applySavedAddress(address)}
                      aria-pressed={selectedAddressId === address.addressId}
                      className={`w-full rounded-xl border px-4 py-3 text-left text-sm transition ${selectedAddressId === address.addressId ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200' : 'border-slate-200 hover:border-emerald-300'}`}
                    >
                      <span className="font-bold">{address.addressName || '배송지'}</span>
                      {address.defaultAddress && (
                        <span className="ml-2 text-xs font-semibold text-emerald-700">기본</span>
                      )}
                      <span className="mt-1 block text-xs text-slate-500">
                        {address.recipientName}, {address.addressBase} {address.addressDetail}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {([
                  ['recipientName', '받는 분', 'name', false, true],
                  ['recipientPhone', '연락처', 'tel', false, true],
                  ['zipCode', '우편번호', 'postal-code', false, true],
                  ['addressBase', '기본 주소', 'address-line1', true, true],
                  ['addressDetail', '상세 주소', 'address-line2', true, false],
                  ['deliveryRequest', '배송 요청사항 (선택)', 'off', true, false],
                ] as const).map(([key, label, autoComplete, wide, required]) => (
                  <label key={key} className={`block text-xs font-semibold text-slate-600 ${wide ? 'sm:col-span-2' : ''}`}>
                    {label}
                    <input
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal text-slate-900 outline-none focus:border-emerald-500"
                      autoComplete={autoComplete}
                      inputMode={key === 'recipientPhone' || key === 'zipCode' ? 'numeric' : undefined}
                      required={required}
                      disabled={checkoutDataLoading || orderPending}
                      value={key === 'recipientName' ? effectiveRecipient.recipientName : (recipient[key] ?? '')}
                      onChange={(event) => {
                        setSelectedAddressId(null)
                        setRecipient({ ...recipient, [key]: event.target.value })
                      }}
                    />
                  </label>
                ))}
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">저장해 두면 다음 주문에서 고르기만 하면 돼요.</p>
                  <button
                    type="button"
                    disabled={checkoutDataLoading || orderPending || createAddressMutation.isPending || !effectiveRecipient.addressBase}
                    onClick={saveCurrentAddress}
                    className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {createAddressMutation.isPending ? '저장하는 중' : '배송지 저장'}
                  </button>
                </div>
                {createAddressMutation.isSuccess && (
                  <p className="sm:col-span-2 text-xs text-emerald-700">배송지를 저장했어요.</p>
                )}
                {addressesQuery.isError && (
                  <p className="sm:col-span-2 text-xs text-red-600">저장한 배송지를 불러오지 못했어요.</p>
                )}
              </div>
            </div>
          </section>
          <aside className="h-fit rounded-2xl bg-slate-950 p-6 text-white">
            <h2 className="font-bold">결제 요약</h2>
            <div className="mt-5 space-y-3 text-sm text-slate-300">
              <div className="flex justify-between">
                <span>상품 금액</span>
                <span>{money(productAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span>배송비</span>
                <span>{money(DELIVERY_FEE_PER_SELLER)}</span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-3 text-base font-bold text-white">
                <span>총 결제 금액</span>
                <span>{money(totalAmount)}</span>
              </div>
            </div>
            {validationError && <p role="alert" className="mt-4 text-xs text-red-300">{validationError}</p>}
            {isDemo && <p className="mt-4 text-xs leading-5 text-slate-400">데모라서 실제 결제창 없이 바로 결제 완료로 넘어가요.</p>}
            <button
              type="button"
              disabled={checkoutDataLoading || orderPending}
              onClick={() => void submitOrder()}
              className="mt-7 w-full rounded-xl bg-emerald-400 px-4 py-3.5 text-sm font-black text-emerald-950 hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checkoutDataLoading ? '배송지를 불러오는 중' : orderPending ? '주문하는 중' : `${money(totalAmount)} 결제하기`}
            </button>
          </aside>
        </div>
      </main>
    </PublicLayout>
  )
}

function PaymentSuccessPage() {
  const [searchParams] = useSearchParams()
  const confirmPaymentMutation = useConfirmPayment()
  const paymentKey = searchParams.get('paymentKey')
  const tossOrderId = searchParams.get('orderId')
  const amountParam = searchParams.get('amount')
  const amount = amountParam ? Number(amountParam) : null
  const hasValidPaymentParams = Boolean(
    paymentKey &&
      tossOrderId &&
      amount !== null &&
      Number.isSafeInteger(amount) &&
      amount > 0,
  )
  const [confirmationStatus, setConfirmationStatus] = useState<'confirming' | 'success' | 'error'>(
    hasValidPaymentParams ? 'confirming' : 'error',
  )
  const confirmationStartedRef = useRef(false)

  const confirmPaymentRequest = useCallback(async () => {
    if (!paymentKey || !tossOrderId || amount === null) return

    try {
      await confirmPaymentMutation.mutateAsync({ paymentKey, tossOrderId, amount })
      sessionStorage.removeItem(pendingPaymentOrderKey)
      setConfirmationStatus('success')
    } catch {
      setConfirmationStatus('error')
    }
  }, [amount, confirmPaymentMutation, paymentKey, tossOrderId])

  useEffect(() => {
    if (!hasValidPaymentParams || confirmationStartedRef.current) return
    confirmationStartedRef.current = true
    void confirmPaymentRequest()
  }, [confirmPaymentRequest, hasValidPaymentParams])

  const confirmationSuccess = confirmationStatus === 'success'
  const confirmationError = confirmationStatus === 'error'

  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-20 sm:py-28">
        <section className="rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm sm:p-10">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-3xl">
            {confirmationSuccess ? '✓' : confirmationError ? '!' : '…'}
          </div>
          <h1 className="mt-6 text-2xl font-black text-slate-950">
            {!hasValidPaymentParams
              ? '결제 정보를 확인할 수 없어요'
              : confirmationSuccess
                ? '결제가 끝났어요'
                : confirmationError
                  ? '결제를 확정하지 못했어요'
                  : '결제를 확정하는 중이에요'}
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            {!hasValidPaymentParams
              ? '결제 결과가 전달되지 않았어요. 주문 내역에서 상태를 확인해 주세요.'
              : confirmationSuccess
                ? '판매자가 상품을 준비하면 주문 내역에서 배송 상태를 볼 수 있어요.'
                : confirmationError
                  ? '결제 정보는 확인했지만 최종 승인이 안 됐어요. 잠시 후 다시 시도해 주세요.'
                  : '잠시만 기다려 주세요.'}
          </p>
          {hasValidPaymentParams && (
            <div className="mt-7 space-y-3 rounded-2xl bg-slate-50 p-5 text-left text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">주문번호</span>
                <span className="max-w-[70%] truncate font-mono font-semibold text-slate-900">{tossOrderId}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">결제 금액</span>
                <span className="font-bold text-slate-900">{amount?.toLocaleString('ko-KR')}원</span>
              </div>
            </div>
          )}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
            {confirmationError && hasValidPaymentParams && (
              <button
                type="button"
                onClick={() => {
                  confirmationStartedRef.current = true
                  setConfirmationStatus('confirming')
                  void confirmPaymentRequest()
                }}
                disabled={confirmPaymentMutation.isPending}
                className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                다시 결제 확정하기
              </button>
            )}
            {!hasValidPaymentParams && (
              <Link to="/checkout" className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50">
                결제 화면으로 돌아가기
              </Link>
            )}
            {(confirmationSuccess || confirmationError) && (
              <Link to="/orders" className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50">
                주문 내역 보기
              </Link>
            )}
          </div>
        </section>
      </main>
    </PublicLayout>
  )
}

function PaymentFailPage() {
  const [searchParams] = useSearchParams()
  const code = searchParams.get('code')
  const message = searchParams.get('message')
  const tossOrderId = searchParams.get('orderId')
  const [orderCancellationMessage, setOrderCancellationMessage] = useState<string | null>(null)

  useEffect(() => {
    const pendingOrderId = sessionStorage.getItem(pendingPaymentOrderKey)
    if (!pendingOrderId) return

    void cancelUnpaidOrder(pendingOrderId)
      .then((canceled) => {
        sessionStorage.removeItem(pendingPaymentOrderKey)
        setOrderCancellationMessage(
          canceled ? '결제가 안 돼서 주문을 취소하고 잡아 둔 재고를 풀었어요.' : '주문 상태를 확인했어요.',
        )
      })
      .catch(() => {
        setOrderCancellationMessage('주문이 취소됐는지 주문 내역에서 확인해 주세요.')
      })
  }, [])

  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-20 sm:py-28">
        <section className="rounded-3xl border border-orange-200 bg-white p-7 text-center shadow-sm sm:p-10">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-orange-100 text-3xl">!</div>
          <h1 className="mt-6 text-2xl font-black text-slate-950">결제가 취소됐거나 실패했어요</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">결제는 처리되지 않았어요. 결제 정보를 확인하고 다시 시도해 주세요.</p>
          {orderCancellationMessage && <p className="mt-3 text-sm font-semibold text-emerald-700">{orderCancellationMessage}</p>}
          {(code || message || tossOrderId) && (
            <div className="mt-7 space-y-3 rounded-2xl bg-slate-50 p-5 text-left text-sm">
              {code && <div className="flex items-center justify-between gap-4"><span className="text-slate-500">오류 코드</span><span className="font-mono font-semibold text-slate-900">{code}</span></div>}
              {message && <div className="flex items-start justify-between gap-4"><span className="shrink-0 text-slate-500">상세 내용</span><span className="text-right font-semibold text-slate-900">{message}</span></div>}
              {tossOrderId && <div className="flex items-center justify-between gap-4"><span className="text-slate-500">주문번호</span><span className="max-w-[70%] truncate font-mono font-semibold text-slate-900">{tossOrderId}</span></div>}
            </div>
          )}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Link to="/checkout" className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800">다시 결제하기</Link>
            <Link to="/orders" className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50">주문 내역 보기</Link>
          </div>
        </section>
      </main>
    </PublicLayout>
  )
}

function AuthPage() {
  const location = useLocation()
  const isSignup = location.pathname === '/signup'
  const isAdminLogin = location.pathname === '/admin/login'
  const navigate = useNavigate()
  const [form, setForm] = useState({ username: '', password: '', name: '' })
  const mutation = useMutation({
    mutationFn: async () => {
      if (isSignup) {
        await signup({ username: form.username, password: form.password, name: form.name })
        return null
      }
      return isAdminLogin
        ? adminLogin({ username: form.username, password: form.password })
        : login({ username: form.username, password: form.password })
    },
    onSuccess: () => {
      notifyAuthChange()
      navigate(isSignup ? '/login' : isAdminLogin ? '/admin' : '/')
    },
  })

  return (
    <div className="flex min-h-screen items-center justify-center bg-emerald-50 px-5 py-8 sm:py-12">
      <div className="flex w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-white shadow-xl shadow-emerald-900/5">
        <div
          className="order-first h-36 bg-cover bg-center bg-no-repeat bg-emerald-50 sm:h-48 lg:h-64"
          style={{ backgroundImage: "url('/images/parut.png')" }}
          role="img"
          aria-label="파릇 신선식품 서비스 소개"
        />
        <div className="p-7 sm:p-10">
        <Link to="/" className="text-xl font-black text-emerald-700">
          parut<span className="text-orange-500">.</span>
        </Link>
        <h1 className="mt-10 text-3xl font-black">
          {isSignup ? '회원가입' : isAdminLogin ? '관리자 로그인' : '로그인'}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          {isSignup
            ? '아이디와 비밀번호만 있으면 가입할 수 있어요.'
            : isAdminLogin
              ? '운영자 계정으로 로그인해 주세요.'
              : '로그인하면 타임딜 주문과 오픈 알림을 쓸 수 있어요.'}
        </p>
        <form
          className="mt-8 space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            mutation.mutate()
          }}
        >
          {isDemo && (
            <p className="rounded-xl bg-emerald-50 px-4 py-3 text-xs leading-5 text-emerald-800">
              데모에서는 화면 맨 위 바에서 구매자, 판매자, 관리자를 눌러 바로 들어갈 수 있어요.
            </p>
          )}
          {isSignup && (
            <label className="block text-xs font-bold text-slate-600">
              이름
              <input
                required
                autoComplete="name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none focus:border-emerald-500"
              />
            </label>
          )}
          <label className="block text-xs font-bold text-slate-600">
            아이디
            <input
              required
              autoComplete="username"
              value={form.username}
              onChange={(event) => setForm({ ...form, username: event.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none focus:border-emerald-500"
            />
          </label>
          <label className="block text-xs font-bold text-slate-600">
            비밀번호
            <input
              required
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none focus:border-emerald-500"
              type="password"
            />
          </label>
          {mutation.isError && (
            <p role="alert" className="text-xs text-red-600">
              {errorMessage(mutation.error, isSignup ? '가입하지 못했어요. 입력한 내용을 확인해 주세요.' : '아이디나 비밀번호가 맞지 않아요.')}
            </p>
          )}
          <button
            disabled={mutation.isPending}
            className="w-full rounded-xl bg-emerald-700 py-3.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mutation.isPending
              ? '처리 중'
              : isSignup
                ? '회원가입'
                : isAdminLogin
                  ? '관리자 로그인'
                  : '로그인'}
          </button>
        </form>
        <div className="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-slate-500">
          {isSignup ? (
            <Link to="/login" className="hover:text-emerald-700">
              로그인으로 돌아가기
            </Link>
          ) : (
            <>
              <Link
                to="/signup"
                className="font-bold text-orange-600 hover:text-orange-700"
              >
                회원가입
              </Link>
              <Link
                to="/login"
                className={isAdminLogin ? 'hover:text-emerald-700' : 'font-bold text-emerald-700'}
              >
                일반 로그인
              </Link>
              <Link
                to="/seller/login"
                className="hover:text-emerald-700"
              >
                판매자 로그인
              </Link>
              <Link
                to="/admin/login"
                className={isAdminLogin ? 'font-bold text-emerald-700' : 'hover:text-emerald-700'}
              >
                관리자 로그인
              </Link>
            </>
          )}
        </div>
        </div>
      </div>
    </div>
  )
}

type AddressFormState = {
  addressName: string
  recipientName: string
  recipientPhone: string
  zipCode: string
  addressBase: string
  addressDetail: string
  defaultAddress: boolean
}

const emptyAddressForm: AddressFormState = {
  addressName: '',
  recipientName: '',
  recipientPhone: '',
  zipCode: '',
  addressBase: '',
  addressDetail: '',
  defaultAddress: false,
}

function MyPage() {
  const isAuthenticated = Boolean(authStorage.getAccessToken())
  const userQuery = useMyInfo(isAuthenticated)
  const addressesQuery = useAddresses(isAuthenticated)
  const updateUserMutation = useUpdateMyInfo()
  const deleteUserMutation = useDeleteMyInfo()
  const createAddressMutation = useCreateAddress()
  const updateAddressMutation = useUpdateAddress()
  const defaultAddressMutation = useSetDefaultAddress()
  const deleteAddressMutation = useDeleteAddress()
  const [name, setName] = useState('')
  const [slackId, setSlackId] = useState('')
  const [addressForm, setAddressForm] = useState<AddressFormState>(emptyAddressForm)
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null)
  const addressFormRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (userQuery.data) {
      setName(userQuery.data.name)
      setSlackId(userQuery.data.slackId ?? '')
    }
  }, [userQuery.data])

  useEffect(() => {
    if (editingAddressId) {
      addressFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [editingAddressId])

  if (!isAuthenticated) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-12 sm:px-8">
          <h1 className="text-3xl font-black">마이페이지</h1>
          <LoginRequired message="로그인하면 내 정보와 배송지를 관리할 수 있어요." />
        </main>
      </PublicLayout>
    )
  }

  const addresses = addressesQuery.data ?? []
  const addressMutationPending =
    createAddressMutation.isPending || updateAddressMutation.isPending

  function startAddressEdit(address: Address) {
    setEditingAddressId(address.addressId)
    setAddressForm({
      addressName: address.addressName ?? '',
      recipientName: address.recipientName ?? '',
      recipientPhone: address.recipientPhone ?? '',
      zipCode: address.zipCode ?? '',
      addressBase: address.addressBase ?? '',
      addressDetail: address.addressDetail ?? '',
      defaultAddress: address.defaultAddress,
    })
  }

  function resetAddressForm() {
    setEditingAddressId(null)
    setAddressForm(emptyAddressForm)
  }

  function saveAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editingAddressId) {
      updateAddressMutation.mutate(
        { addressId: editingAddressId, input: addressForm },
        { onSuccess: resetAddressForm },
      )
      return
    }
    createAddressMutation.mutate(addressForm, { onSuccess: resetAddressForm })
  }

  return (
    <PublicLayout>
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <h1 className="text-3xl font-black tracking-tight text-slate-950">마이페이지</h1>
        <div className="mt-8 grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-bold">내 정보</h2>
            {userQuery.isPending ? (
              <div className="mt-5 h-32 animate-pulse rounded-xl bg-slate-100" />
            ) : (
              <form
                className="mt-5 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (userQuery.data) {
                    updateUserMutation.mutate({ userId: userQuery.data.id, input: { name, slackId } })
                  }
                }}
              >
                <p className="text-sm text-slate-500">아이디: {userQuery.data?.username}</p>
                <label className="block text-xs font-bold text-slate-600">
                  이름
                  <input
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold text-slate-600">
                  Slack ID <span className="font-normal text-slate-400">(선택)</span>
                  <input
                    value={slackId}
                    onChange={(event) => setSlackId(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal"
                  />
                </label>
                <button className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white">
                  {updateUserMutation.isPending ? '저장하는 중' : '정보 저장'}
                </button>
                {updateUserMutation.isSuccess && <p className="text-xs text-emerald-700">내 정보를 저장했어요.</p>}
                <button
                  type="button"
                  disabled={deleteUserMutation.isPending || !userQuery.data}
                  onClick={() => {
                    if (userQuery.data && window.confirm('탈퇴하면 주문 내역과 배송지를 다시 볼 수 없어요. 탈퇴할까요?')) {
                      deleteUserMutation.mutate(userQuery.data.id, { onSuccess: () => void logout() })
                    }
                  }}
                  className="w-full rounded-xl border border-red-200 px-4 py-3 text-sm font-bold text-red-600 disabled:opacity-50"
                >
                  회원 탈퇴
                </button>
              </form>
            )}
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-bold">배송지 관리</h2>
                <p className="mt-1 text-sm text-slate-500">주문할 때 고를 배송지를 미리 저장해 둘 수 있어요.</p>
              </div>
              <span className="text-xs text-slate-400">{addresses.length}개</span>
            </div>
            <div className="mt-5 space-y-3">
              {addressesQuery.isPending && <div className="h-24 animate-pulse rounded-xl bg-slate-100" />}
              {!addressesQuery.isPending && addresses.length === 0 && (
                <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">아직 저장한 배송지가 없어요.</p>
              )}
              {addresses.map((address) => (
                <div
                  key={address.addressId}
                  className={`rounded-xl border p-4 transition ${editingAddressId === address.addressId ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200' : 'border-slate-200'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold">{address.addressName || '배송지'}</p>
                      <p className="mt-1 text-sm text-slate-600">{address.recipientName}, {address.recipientPhone}</p>
                      <p className="mt-1 text-sm text-slate-500">({address.zipCode}) {address.addressBase} {address.addressDetail}</p>
                    </div>
                    {address.defaultAddress && <StatusBadge tone="green">기본 배송지</StatusBadge>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!address.defaultAddress && (
                      <button type="button" onClick={() => defaultAddressMutation.mutate(address.addressId)} className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">기본으로 설정</button>
                    )}
                    <button type="button" onClick={() => startAddressEdit(address)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">수정</button>
                    <button type="button" onClick={() => { if (window.confirm('이 배송지를 삭제할까요?')) deleteAddressMutation.mutate(address.addressId) }} className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-600">삭제</button>
                  </div>
                </div>
              ))}
            </div>
            <form ref={addressFormRef} className="mt-5 grid gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2" onSubmit={saveAddress}>
              <h3 className="sm:col-span-2 font-bold">{editingAddressId ? '배송지 수정' : '배송지 추가'}</h3>
              {([
                ['addressName', '배송지 이름'],
                ['recipientName', '받는 분'],
                ['recipientPhone', '연락처'],
                ['zipCode', '우편번호'],
                ['addressBase', '기본 주소'],
                ['addressDetail', '상세 주소'],
              ] as const).map(([field, label]) => {
                const optional = field === 'addressName' || field === 'addressDetail'
                return (
                  <label key={field} className={`block text-xs font-bold text-slate-600 ${field === 'addressBase' ? 'sm:col-span-2' : ''}`}>
                    {label} {optional && <span className="font-normal text-slate-400">(선택)</span>}
                    <input
                      required={!optional}
                      value={addressForm[field]}
                      inputMode={field === 'recipientPhone' || field === 'zipCode' ? 'numeric' : undefined}
                      autoComplete={field === 'recipientName' ? 'name' : field === 'recipientPhone' ? 'tel' : field === 'zipCode' ? 'postal-code' : field === 'addressBase' ? 'address-line1' : field === 'addressDetail' ? 'address-line2' : 'off'}
                      onChange={(event) => setAddressForm((current) => ({ ...current, [field]: event.target.value }))}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal"
                    />
                  </label>
                )
              })}
              {!editingAddressId && (
                <label className="sm:col-span-2 flex items-center gap-2 text-sm text-slate-600">
                  <input type="checkbox" checked={addressForm.defaultAddress} onChange={(event) => setAddressForm((current) => ({ ...current, defaultAddress: event.target.checked }))} />
                  기본 배송지로 설정
                </label>
              )}
              <div className="sm:col-span-2 flex gap-2">
                <button disabled={addressMutationPending} className="rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{addressMutationPending ? '저장하는 중' : editingAddressId ? '배송지 수정' : '배송지 추가'}</button>
                {editingAddressId && <button type="button" onClick={resetAddressForm} className="rounded-xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-700">취소</button>}
              </div>
            </form>
          </section>
        </div>
      </main>
    </PublicLayout>
  )
}

function SellerLoginPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ username: '', password: '' })
  const mutation = useMutation({
    mutationFn: () => sellerLogin(form),
    onSuccess: () => {
      notifyAuthChange()
      navigate('/seller')
    },
  })

  return (
    <div className="flex min-h-screen items-center justify-center bg-emerald-50 px-5 py-8 sm:py-12">
      <div className="flex w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-white shadow-xl shadow-emerald-900/5">
        <div
          className="order-first h-36 bg-cover bg-center bg-no-repeat bg-emerald-50 sm:h-48 lg:h-64"
          style={{ backgroundImage: "url('/images/parut.png')" }}
          role="img"
          aria-label="파릇 판매자 서비스 소개"
        />
        <div className="p-7 sm:p-10">
        <Link to="/" className="text-xl font-black text-emerald-700">
          parut<span className="text-orange-500">.</span>
        </Link>
        <h1 className="mt-10 text-3xl font-black">판매자 로그인</h1>
        <p className="mt-2 text-sm text-slate-500">관리자 승인을 받은 판매자 계정으로 로그인해 주세요.</p>
        <form
          className="mt-8 space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            mutation.mutate()
          }}
        >
          {isDemo && (
            <p className="rounded-xl bg-emerald-50 px-4 py-3 text-xs leading-5 text-emerald-800">
              데모에서는 화면 맨 위 바에서 판매자를 누르면 바로 들어갈 수 있어요.
            </p>
          )}
          <label className="block text-xs font-bold text-slate-600">
            판매자 아이디
            <input
              required
              autoComplete="username"
              value={form.username}
              onChange={(event) => setForm({ ...form, username: event.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none focus:border-emerald-500"
            />
          </label>
          <label className="block text-xs font-bold text-slate-600">
            비밀번호
            <input
              required
              autoComplete="current-password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none focus:border-emerald-500"
              type="password"
            />
          </label>
          {mutation.isError && (
            <p role="alert" className="text-xs text-red-600">
              {errorMessage(mutation.error, '로그인하지 못했어요. 승인된 판매자 계정인지 확인해 주세요.')}
            </p>
          )}
          <button
            disabled={mutation.isPending}
            className="w-full rounded-xl bg-emerald-700 py-3.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mutation.isPending ? '로그인하는 중' : '판매자 로그인'}
          </button>
        </form>
        <div className="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-slate-500">
          <Link to="/login" className="hover:text-emerald-700">
            일반 로그인
          </Link>
          <Link to="/seller/login" className="font-bold text-emerald-700">
            판매자 로그인
          </Link>
          <Link to="/admin/login" className="hover:text-emerald-700">
            관리자 로그인
          </Link>
          <Link to="/seller/apply" className="font-semibold text-orange-600">
            판매자 신청하기
          </Link>
        </div>
        </div>
      </div>
    </div>
  )
}

const emptySellerApplication: SellerApplicationRequest = {
  loginId: '',
  password: '',
  companyName: '',
  bizRegNo: '',
  repName: '',
  bizAddress: '',
  managerName: '',
  managerPhone: '',
  managerEmail: '',
  slackId: '',
}

const emptySellerReapply: SellerUpdateInput = {
  companyName: '',
  bizAddress: '',
  managerName: '',
  managerPhone: '',
  managerEmail: '',
  slackId: '',
}

function SellerReapplyPage() {
  const navigate = useNavigate()
  const profileQuery = useMySellerInfo(Boolean(authStorage.getAccessToken()))
  const mutation = useUpdateMySellerInfo()
  const [form, setForm] = useState<SellerUpdateInput>(emptySellerReapply)

  useEffect(() => {
    if (profileQuery.data) {
      setForm({
        companyName: profileQuery.data.companyName,
        bizAddress: profileQuery.data.bizAddress,
        managerName: profileQuery.data.managerName,
        managerPhone: profileQuery.data.managerPhone,
        managerEmail: profileQuery.data.managerEmail,
        slackId: profileQuery.data.slackId ?? '',
      })
    }
  }, [profileQuery.data])

  const fields: Array<[keyof SellerUpdateInput, string, string, 'text' | 'email']> = [
    ['companyName', '업체명', '업체명', 'text'],
    ['bizAddress', '사업장 주소', '사업장 주소', 'text'],
    ['managerName', '담당자명', '담당자명', 'text'],
    ['managerPhone', '담당자 전화번호', '담당자 전화번호', 'text'],
    ['managerEmail', '담당자 이메일', '담당자 이메일', 'email'],
    ['slackId', 'Slack ID', '선택 입력', 'text'],
  ]

  return (
    <div className="min-h-screen bg-emerald-50 px-5 py-10 sm:py-16">
      <div className="mx-auto max-w-2xl rounded-3xl bg-white p-7 shadow-xl shadow-emerald-900/5 sm:p-10">
        <Link to="/" className="text-xl font-black text-emerald-700">parut<span className="text-orange-500">.</span></Link>
        <h1 className="mt-10 text-3xl font-black">판매자 재신청</h1>
        <p className="mt-2 text-sm text-slate-500">반려된 신청 정보를 고쳐서 다시 심사를 받아요.</p>
        {profileQuery.isPending ? <div className="mt-8 h-64 animate-pulse rounded-xl bg-slate-100" /> : profileQuery.isError || !profileQuery.data ? <p className="mt-8 text-sm text-red-600">판매자 정보를 불러오지 못했어요.</p> : <form className="mt-8 grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); mutation.mutate({ sellerId: profileQuery.data.id, input: form }, { onSuccess: () => navigate('/seller') }) }}>
          {fields.map(([field, label, placeholder, type]) => <label key={field} className={field === 'bizAddress' ? 'sm:col-span-2' : ''}><span className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span><input required={field !== 'slackId'} value={form[field] ?? ''} onChange={(event) => setForm((current) => ({ ...current, [field]: event.target.value }))} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-emerald-500" placeholder={placeholder} type={type} /></label>)}
          {mutation.isError && <p className="sm:col-span-2 text-xs text-red-600">{errorMessage(mutation.error, '재신청하지 못했어요. 입력한 내용을 확인해 주세요.')}</p>}
          <button disabled={mutation.isPending} className="sm:col-span-2 rounded-xl bg-emerald-700 py-3.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{mutation.isPending ? '신청하는 중' : '재신청하기'}</button>
        </form>}
      </div>
    </div>
  )
}

function SellerApplyPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState(emptySellerApplication)
  const mutation = useMutation({
    mutationFn: () => applyAsSeller(form),
    onSuccess: () => navigate('/seller/login'),
  })
  const update = (field: keyof SellerApplicationRequest, value: string) => {
    setForm((current) => ({ ...current, [field]: value }))
  }
  const fields: Array<[
    keyof SellerApplicationRequest,
    string,
    string,
    'text' | 'password' | 'email',
  ]> = [
    ['loginId', '판매자 로그인 아이디', '', 'text'],
    ['password', '비밀번호', '', 'password'],
    ['companyName', '업체명', '', 'text'],
    ['bizRegNo', '사업자등록번호', '000-00-00000', 'text'],
    ['repName', '대표자명', '', 'text'],
    ['bizAddress', '사업장 주소', '', 'text'],
    ['managerName', '담당자명', '', 'text'],
    ['managerPhone', '담당자 전화번호', '010-1234-5678', 'text'],
    ['managerEmail', '담당자 이메일', 'name@example.com', 'email'],
    ['slackId', 'Slack ID', '선택 입력', 'text'],
  ]

  return (
    <div className="min-h-screen bg-emerald-50 px-5 py-10 sm:py-16">
      <div className="mx-auto max-w-2xl rounded-3xl bg-white p-7 shadow-xl shadow-emerald-900/5 sm:p-10">
        <Link to="/" className="text-xl font-black text-emerald-700">
          parut<span className="text-orange-500">.</span>
        </Link>
        <h1 className="mt-10 text-3xl font-black">판매자 신청</h1>
        <p className="mt-2 text-sm text-slate-500">
          관리자가 승인하면 판매자 센터에서 상품과 타임딜을 등록할 수 있어요.
        </p>
        <form
          className="mt-8 grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            mutation.mutate()
          }}
        >
          {fields.map(([field, label, placeholder, type]) => (
            <label key={field} className={field === 'bizAddress' ? 'sm:col-span-2' : ''}>
              <span className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span>
              <input
                required={field !== 'slackId'}
                value={form[field] ?? ''}
                onChange={(event) => update(field, event.target.value)}
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                placeholder={placeholder}
                type={type}
              />
            </label>
          ))}
          {mutation.isError && (
            <p className="sm:col-span-2 text-xs text-red-600">
              {errorMessage(mutation.error, '신청하지 못했어요. 이미 쓰는 아이디인지 확인해 주세요.')}
            </p>
          )}
          <button
            disabled={mutation.isPending}
            className="sm:col-span-2 rounded-xl bg-emerald-700 py-3.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mutation.isPending ? '신청하는 중' : '판매자 신청하기'}
          </button>
        </form>
        <div className="mt-6 text-center text-xs text-slate-500">
          이미 신청하셨다면{' '}
          <Link to="/seller/login" className="font-semibold text-emerald-700">
            판매자 로그인
          </Link>
        </div>
      </div>
    </div>
  )
}

function SellerAccessPage({ section = 'dashboard' }: { section?: string }) {
  const role = authStorage.getRole()
  const hasToken = Boolean(authStorage.getAccessToken())
  const statusQuery = useMySellerApplicationStatus(
    hasToken && (role === 'PENDING_SELLER' || role === 'SELLER'),
  )

  if (role === 'SELLER') return <DashboardPage role="seller" section={section} />

  if (!hasToken || (role !== 'CUSTOMER' && role !== 'ADMIN' && role !== 'PENDING_SELLER')) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-20 text-center sm:px-8">
          <h1 className="text-3xl font-black">판매자 로그인이 필요해요</h1>
          <p className="mt-3 text-sm text-slate-500">
            판매자 센터는 관리자 승인을 받은 판매자 계정으로 들어올 수 있어요.
          </p>
          <div className="mt-8 flex justify-center gap-3">
            <Link to="/seller/login" className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">
              판매자 로그인
            </Link>
            <Link to="/seller/apply" className="rounded-xl bg-slate-100 px-5 py-3 text-sm font-bold text-slate-700">
              판매자 신청
            </Link>
          </div>
        </main>
      </PublicLayout>
    )
  }

  if (role === 'CUSTOMER') {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-20 text-center sm:px-8">
          <h1 className="text-3xl font-black">판매자 신청 후 쓸 수 있어요</h1>
          <p className="mt-3 text-sm text-slate-500">
            지금은 구매자 계정으로 로그인돼 있어요. 판매자로 신청하고 관리자가 승인하면 판매자 센터를 쓸 수 있어요.
          </p>
          <Link to="/seller/apply" className="mt-8 inline-block rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">
            판매자 신청하기
          </Link>
        </main>
      </PublicLayout>
    )
  }

  if (role === 'ADMIN') {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-20 text-center sm:px-8">
          <h1 className="text-3xl font-black">관리자 계정으로 로그인돼 있어요</h1>
          <p className="mt-3 text-sm text-slate-500">판매자 기능은 판매자 계정으로 들어와서 써 주세요.</p>
          <Link to="/admin" className="mt-8 inline-block rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white">
            관리자 콘솔로 이동
          </Link>
        </main>
      </PublicLayout>
    )
  }

  if (statusQuery.isPending) {
    return (
      <PublicLayout>
        <main className="mx-auto max-w-xl px-5 py-20 text-center sm:px-8">
          <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-emerald-600" />
          <p className="mt-4 text-sm text-slate-500">판매자 신청 상태를 확인하는 중이에요.</p>
        </main>
      </PublicLayout>
    )
  }

  const status = statusQuery.data?.status
  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-20 text-center sm:px-8">
        <StatusBadge tone={status === 'REJECTED' ? 'red' : 'orange'}>
          {status === 'REJECTED' ? '신청 반려' : '승인 대기'}
        </StatusBadge>
        <h1 className="mt-4 text-3xl font-black">
          {status === 'REJECTED' ? '판매자 신청이 반려됐어요' : '관리자 승인을 기다리는 중이에요'}
        </h1>
        <p className="mt-3 text-sm text-slate-500">
          {status === 'REJECTED'
            ? statusQuery.data?.rejectReason || '반려 사유를 확인하고 다시 신청해 주세요.'
            : '승인되면 판매자 로그인으로 다시 들어와 주세요.'}
        </p>
        <div className="mt-8 flex justify-center gap-3">
          {status === 'REJECTED' && (
            <Link to="/seller/reapply" className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">
              다시 신청하기
            </Link>
          )}
          <Link to="/seller/login" className="rounded-xl bg-slate-100 px-5 py-3 text-sm font-bold text-slate-700">
            판매자 로그인
          </Link>
        </div>
      </main>
    </PublicLayout>
  )
}

const sellerProductCategories: Array<[ProductCategory, string]> = [
  ['VEGETABLE', '채소'],
  ['FRUIT', '과일'],
  ['GRAIN', '곡물'],
  ['ETC', '기타'],
]

function timeDealStatusLabel(status: string) {
  return ({ SCHEDULED: '오픈 전', ACTIVE: '진행 중', ENDED: '종료', STOPPED: '중지' } as Record<string, string>)[status] ?? status
}

function categoryLabel(category: string) {
  return ({ VEGETABLE: '채소', FRUIT: '과일', GRAIN: '곡물', ETC: '기타' } as Record<string, string>)[category] ?? category
}

function stockStatusLabel(status: string) {
  return ({ AVAILABLE: '판매 가능', SOLD_OUT: '품절', OUT_OF_STOCK: '품절', LOW_STOCK: '마감 임박' } as Record<string, string>)[status] ?? status
}

function productStatusLabel(status: ProductStatus) {
  return status === 'ON_SALE'
    ? '판매 중'
    : status === 'DRAFT'
      ? '판매 준비'
      : status === 'SOLD_OUT'
        ? '품절'
        : status === 'SUSPENDED'
          ? '판매 중지'
          : '삭제'
}

function SellerFormField({
  label,
  hint,
  children,
  className = '',
}: {
  label: string
  hint?: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={className}>
      <span className="block text-xs font-bold text-slate-700">{label}</span>
      {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
      <span className="mt-1.5 block">{children}</span>
    </label>
  )
}

function SellerActionOverlay() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-5 backdrop-blur-[2px]" role="status" aria-live="polite" aria-label="작업 진행 중">
      <div className="flex min-w-[220px] flex-col items-center rounded-2xl bg-white px-8 py-7 text-center shadow-2xl">
        <span className="h-9 w-9 animate-spin rounded-full border-4 border-orange-100 border-t-orange-500" aria-hidden="true" />
        <p className="mt-4 text-sm font-bold text-slate-900">처리하는 중이에요</p>
        <p className="mt-1 text-xs text-slate-500">잠시만 기다려 주세요.</p>
      </div>
    </div>
  )
}

function sellerMutationPending(mutations: Record<string, { isPending: boolean }>) {
  return Object.values(mutations).some((mutation) => mutation.isPending)
}

function sellerActionErrorMessage(error: unknown, fallback: string) {
  if (typeof error !== 'object' || error === null || !('response' in error)) return fallback
  const response = error.response
  if (typeof response !== 'object' || response === null || !('data' in response)) return fallback
  const data = response.data
  if (typeof data !== 'object' || data === null) return fallback
  if ('message' in data && typeof data.message === 'string') return data.message
  if ('errorMessage' in data && typeof data.errorMessage === 'string') return data.errorMessage
  if ('code' in data && typeof data.code === 'string') return `${fallback} (${data.code})`
  return fallback
}

function sellerLocalDateTime(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function defaultSellerStartAt() {
  return sellerLocalDateTime(new Date(Date.now() + 3_600_000))
}

function defaultSellerEndAt() {
  return sellerLocalDateTime(new Date(Date.now() + 86_400_000))
}

function sellerLocalDate() {
  return sellerLocalDateTime().slice(0, 10)
}

function SellerProductEditForm({ productId, onClose }: { productId: string; onClose: () => void }) {
  const detailQuery = useSellerProduct(productId)
  const mutations = useSellerProductMutations()
  const [form, setForm] = useState({
    category: 'VEGETABLE' as ProductCategory,
    name: '',
    description: '',
    price: '',
    appearanceType: 'NORMAL' as AppearanceType,
    origin: '',
    harvestDate: '',
    saleUnit: 'EA' as SaleUnit,
    unitQuantity: '1',
  })

  useEffect(() => {
    const product = detailQuery.data
    if (!product) return
    setForm({
      category: product.category,
      name: product.name,
      description: product.description ?? '',
      price: String(product.price),
      appearanceType: product.appearanceType,
      origin: product.origin,
      harvestDate: product.harvestDate,
      saleUnit: product.saleUnit,
      unitQuantity: String(product.unitQuantity),
    })
  }, [detailQuery.data])

  const update = (field: string, value: string) => setForm((current) => ({ ...current, [field]: value }))
  if (detailQuery.isPending) return <div className="animate-pulse p-5 text-sm text-slate-500">상품 정보를 불러오는 중이에요.</div>
  if (detailQuery.isError || !detailQuery.data) return <div className="p-5 text-sm text-red-600">상품 정보를 불러오지 못했어요.</div>

  return (
    <form
      className="grid gap-3 bg-emerald-50 px-5 py-5 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault()
        mutations.update.mutate({
          productId,
          input: {
            category: form.category,
            name: form.name,
            description: form.description,
            price: Number(form.price),
            appearanceType: form.appearanceType,
            origin: form.origin,
            harvestDate: form.harvestDate,
            saleUnit: form.saleUnit,
            unitQuantity: Number(form.unitQuantity),
          },
        }, { onSuccess: onClose })
      }}
    >
      {sellerMutationPending(mutations) && <SellerActionOverlay />}
      <div className="flex items-center justify-between sm:col-span-2">
        <h4 className="font-bold">상품 정보 수정</h4>
        <button type="button" onClick={onClose} className="text-xs font-semibold text-slate-500">닫기</button>
      </div>
      <SellerFormField label="상품명"><input required value={form.name} onChange={(event) => update('name', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="원산지"><input required value={form.origin} onChange={(event) => update('origin', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="상품 카테고리"><select value={form.category} onChange={(event) => update('category', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">{sellerProductCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></SellerFormField>
      <SellerFormField label="외관 유형"><select value={form.appearanceType} onChange={(event) => update('appearanceType', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="NORMAL">일반 외관</option><option value="UGLY">못난이 상품</option></select></SellerFormField>
      <SellerFormField label="판매 가격"><input required type="number" min="0" value={form.price} onChange={(event) => update('price', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="수확일"><input required type="date" value={form.harvestDate} onChange={(event) => update('harvestDate', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="판매 단위"><select value={form.saleUnit} onChange={(event) => update('saleUnit', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="G">g</option><option value="KG">kg</option><option value="EA">개</option><option value="BOX">박스</option></select></SellerFormField>
      <SellerFormField label="판매 단위 수량"><input required type="number" min="0.01" step="0.01" value={form.unitQuantity} onChange={(event) => update('unitQuantity', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="상품 설명" className="sm:col-span-2"><textarea value={form.description} onChange={(event) => update('description', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      {mutations.update.isError && <p className="sm:col-span-2 text-xs text-red-600">{errorMessage(mutations.update.error, '상품을 고치지 못했어요.')}</p>}
      <button disabled={mutations.update.isPending} className="sm:col-span-2 rounded-lg bg-emerald-700 py-2.5 text-sm font-bold text-white disabled:opacity-50">{mutations.update.isPending ? '저장하는 중' : '수정 내용 저장'}</button>
    </form>
  )
}

function SellerProductManagement() {
  const [keyword, setKeyword] = useState('')
  const [submittedKeyword, setSubmittedKeyword] = useState('')
  const [status, setStatus] = useState<ProductStatus | ''>('')
  const [showCreate, setShowCreate] = useState(false)
  const [actionProductId, setActionProductId] = useState<string | null>(null)
  const [editProductId, setEditProductId] = useState<string | null>(null)
  const [convertProductId, setConvertProductId] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState('')
  const productsQuery = useSellerProducts({
    page: 1,
    keyword: submittedKeyword || undefined,
    status: status || undefined,
  })
  const mutations = useSellerProductMutations()
  const [form, setForm] = useState({
    category: 'VEGETABLE' as ProductCategory,
    name: '',
    description: '',
    price: '',
    appearanceType: 'NORMAL' as AppearanceType,
    origin: '',
    harvestDate: sellerLocalDate(),
    saleUnit: 'EA' as SaleUnit,
    unitQuantity: '1',
    totalQuantity: '0',
    lowStockThreshold: '0',
  })
  const [convertForm, setConvertForm] = useState({
    quantity: '',
    discountRate: '20',
    startAt: defaultSellerStartAt(),
    endAt: defaultSellerEndAt(),
    maxPurchaseQuantity: '1',
    lowStockThreshold: '5',
  })
  const products = productsQuery.data?.content ?? []

  const updateForm = (field: string, value: string) => setForm((current) => ({ ...current, [field]: value }))
  const submitCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    mutations.create.mutate({
      category: form.category,
      name: form.name,
      description: form.description,
      price: Number(form.price),
      appearanceType: form.appearanceType,
      origin: form.origin,
      harvestDate: form.harvestDate,
      saleUnit: form.saleUnit,
      unitQuantity: Number(form.unitQuantity),
      totalQuantity: Number(form.totalQuantity),
      lowStockThreshold: Number(form.lowStockThreshold),
    }, { onSuccess: () => { setShowCreate(false); setSuccessMessage('상품을 등록했어요. 이미지를 올리면 판매를 시작할 수 있어요.') } })
  }

  return (
    <section className="mt-8 space-y-4">
      {sellerMutationPending(mutations) && <SellerActionOverlay />}
      {successMessage && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{successMessage}</div>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-bold text-slate-950">일반 상품 관리</h2>
          <p className="mt-1 text-sm text-slate-500">판매를 시작하려면 이미지와 재고 1개 이상이 있어야 해요.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((current) => !current)}
          className="rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800"
        >
          {showCreate ? '등록 폼 닫기' : '상품 등록'}
        </button>
      </div>

      {showCreate && (
        <form onSubmit={submitCreate} className="grid gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-5 sm:grid-cols-2">
          <h3 className="sm:col-span-2 font-bold">일반 상품 등록</h3>
          <SellerFormField label="상품명" hint="고객에게 표시되는 상품 이름">
            <input required value={form.name} onChange={(event) => updateForm('name', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 논산 설향 딸기" />
          </SellerFormField>
          <SellerFormField label="원산지" hint="상품이 생산된 지역 또는 국가">
            <input required value={form.origin} onChange={(event) => updateForm('origin', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 충남 논산" />
          </SellerFormField>
          <SellerFormField label="상품 카테고리">
            <select value={form.category} onChange={(event) => updateForm('category', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
            {sellerProductCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </SellerFormField>
          <SellerFormField label="외관 유형" hint="못난이 상품 여부를 구분해요">
            <select value={form.appearanceType} onChange={(event) => updateForm('appearanceType', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="NORMAL">일반 외관</option>
            <option value="UGLY">못난이 상품</option>
            </select>
          </SellerFormField>
          <SellerFormField label="판매 가격" hint="원 단위의 상품 판매 가격">
            <input required type="number" min="0" value={form.price} onChange={(event) => updateForm('price', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 12900" />
          </SellerFormField>
          <SellerFormField label="수확일" hint="상품을 수확한 날짜">
            <input required type="date" value={form.harvestDate} onChange={(event) => updateForm('harvestDate', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          </SellerFormField>
          <SellerFormField label="판매 단위" hint="고객 주문 1개가 의미하는 단위">
            <select value={form.saleUnit} onChange={(event) => updateForm('saleUnit', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="G">g</option><option value="KG">kg</option><option value="EA">개</option><option value="BOX">박스</option>
            </select>
          </SellerFormField>
          <SellerFormField label="판매 단위 수량" hint="판매 단위 1개에 포함되는 수량">
            <input required type="number" min="0.01" step="0.01" value={form.unitQuantity} onChange={(event) => updateForm('unitQuantity', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 500" />
          </SellerFormField>
          <SellerFormField label="초기 총 재고" hint="등록 시 준비할 전체 재고 수량. 0이면 판매 시작할 수 없어요.">
            <input required type="number" min="0" value={form.totalQuantity} onChange={(event) => updateForm('totalQuantity', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 100" />
          </SellerFormField>
          <SellerFormField label="재고 부족 기준" hint="남은 수량이 이 값 이하이면 마감 임박으로 표시해요.">
            <input required type="number" min="0" value={form.lowStockThreshold} onChange={(event) => updateForm('lowStockThreshold', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 10" />
          </SellerFormField>
          <SellerFormField label="상품 설명" hint="상품의 특징과 고객에게 전달할 안내 사항" className="sm:col-span-2">
            <textarea value={form.description} onChange={(event) => updateForm('description', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="맛, 보관법, 배송 안내 등" />
          </SellerFormField>
          <p className="sm:col-span-2 rounded-lg bg-white/70 px-3 py-2 text-xs text-slate-600">이미지는 등록한 뒤 목록에서 올려요. JPEG, PNG, WEBP 파일을 쓸 수 있어요.</p>
          {mutations.create.isError && <p className="sm:col-span-2 text-xs text-red-600">{errorMessage(mutations.create.error, '상품을 등록하지 못했어요. 입력한 내용을 확인해 주세요.')}</p>}
          <button disabled={mutations.create.isPending} className="sm:col-span-2 rounded-lg bg-emerald-700 py-2.5 text-sm font-bold text-white disabled:opacity-50">{mutations.create.isPending ? '등록하는 중' : '상품 등록하기'}</button>
        </form>
      )}

      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4">
        <form className="flex flex-1 gap-2" onSubmit={(event) => { event.preventDefault(); setSubmittedKeyword(keyword.trim()) }}>
          <input value={keyword} onChange={(event) => setKeyword(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="상품명 검색" />
          <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white">검색</button>
        </form>
        <select value={status} onChange={(event) => setStatus(event.target.value as ProductStatus | '')} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
          <option value="">전체 상태</option><option value="DRAFT">판매 준비</option><option value="ON_SALE">판매 중</option><option value="SOLD_OUT">품절</option><option value="SUSPENDED">판매 중지</option>
        </select>
      </div>

      {productsQuery.isPending && <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />}
      {productsQuery.isError && <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">상품 목록을 불러오지 못했어요.</div>}
      {!productsQuery.isPending && !productsQuery.isError && products.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">{submittedKeyword || status ? '조건에 맞는 상품이 없어요.' : '아직 등록한 상품이 없어요. 오른쪽 위 상품 등록으로 시작해 보세요.'}</div>}
      {products.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">상품</th><th className="px-5 py-3">카테고리</th><th className="px-5 py-3">판매가</th><th className="px-5 py-3">상태</th><th className="px-5 py-3">관리</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((product) => (
                <Fragment key={product.productId}>
                  <tr>
                    <td className="px-5 py-4 font-semibold text-slate-900"><div className="flex items-center gap-3"><div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-emerald-50">{product.imageUrl ? <img src={product.imageUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-emerald-300" aria-label="이미지 없음"><Icon name="leaf" /></div>}</div><div className="min-w-0"><p className="truncate">{product.name}</p><div className="mt-1 font-mono text-[10px] font-normal text-slate-400">{product.productId}</div></div></div></td>
                    <td className="px-5 py-4 text-slate-500">{categoryLabel(product.category)}</td>
                    <td className="px-5 py-4">{money(product.price)}</td>
                    <td className="px-5 py-4"><StatusBadge tone={product.status === 'ON_SALE' ? 'green' : product.status === 'SOLD_OUT' ? 'red' : 'orange'}>{productStatusLabel(product.status)}</StatusBadge></td>
                    <td className="px-5 py-4"><div className="flex flex-wrap gap-2">
                      <label className="cursor-pointer whitespace-nowrap rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 focus-within:ring-2 focus-within:ring-blue-400">
                        {mutations.uploadImage.isPending && mutations.uploadImage.variables?.productId === product.productId ? '올리는 중' : '이미지 등록'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          disabled={mutations.uploadImage.isPending}
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            if (file) mutations.uploadImage.mutate({ productId: product.productId, file })
                            event.target.value = ''
                          }}
                        />
                      </label>
                      {product.status === 'ON_SALE' ? (
                        <button type="button" onClick={() => mutations.updateStatus.mutate({ productId: product.productId, status: 'SUSPENDED' })} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">판매 중지</button>
                      ) : product.status === 'DRAFT' || product.status === 'SUSPENDED' ? (
                        <button type="button" onClick={() => mutations.updateStatus.mutate({ productId: product.productId, status: 'ON_SALE' })} className="rounded-lg bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-700">판매 시작</button>
                      ) : (
                        <span title="품절 상품은 재고를 채우면 다시 판매할 수 있어요." className="whitespace-nowrap rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-400">재고 채우면 판매 가능</span>
                      )}
                      <button type="button" onClick={() => setConvertProductId(convertProductId === product.productId ? null : product.productId)} className="rounded-lg bg-orange-100 px-3 py-2 text-xs font-bold text-orange-700">타임딜 전환</button>
                      <button type="button" onClick={() => setActionProductId(actionProductId === product.productId ? null : product.productId)} aria-expanded={actionProductId === product.productId} className="whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">더 보기</button>
                    </div></td>
                  </tr>
                  {actionProductId === product.productId && <tr><td colSpan={5} className="bg-slate-50 px-5 py-3"><div className="flex flex-wrap items-center gap-2"><span className="mr-2 text-xs font-semibold text-slate-500">상품 관리</span><button type="button" onClick={() => { setEditProductId(editProductId === product.productId ? null : product.productId); setActionProductId(null) }} className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">상품 수정</button><button type="button" onClick={() => { if (window.confirm('이 상품을 삭제할까요?')) mutations.remove.mutate(product.productId); setActionProductId(null) }} className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">상품 삭제</button><button type="button" onClick={() => setActionProductId(null)} className="ml-auto rounded-lg px-3 py-2 text-xs font-semibold text-slate-500">닫기</button></div></td></tr>}
                  {editProductId === product.productId && <tr><td colSpan={5}><SellerProductEditForm productId={product.productId} onClose={() => setEditProductId(null)} /></td></tr>}
                  {convertProductId === product.productId && (
                    <tr><td colSpan={5} className="bg-orange-50 px-5 py-4">
                      <form className="grid gap-2 sm:grid-cols-3" onSubmit={(event) => { event.preventDefault(); mutations.convert.mutate({ productId: product.productId, quantity: Number(convertForm.quantity), discountRate: Number(convertForm.discountRate), startAt: new Date(convertForm.startAt).toISOString(), endAt: new Date(convertForm.endAt).toISOString(), maxPurchaseQuantity: Number(convertForm.maxPurchaseQuantity), lowStockThreshold: Number(convertForm.lowStockThreshold) }, { onSuccess: () => setConvertProductId(null) }) }}>
                        <SellerFormField label="타임딜 전환 수량" hint="일반 상품 재고에서 타임딜로 이동할 수량">
                          <input required type="number" min="1" value={convertForm.quantity} onChange={(event) => setConvertForm({ ...convertForm, quantity: event.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 30" />
                        </SellerFormField>
                        <SellerFormField label="할인율" hint="일반 상품 가격에 적용할 할인 비율(%)">
                          <input required type="number" min="0" step="0.1" value={convertForm.discountRate} onChange={(event) => setConvertForm({ ...convertForm, discountRate: event.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 20" />
                        </SellerFormField>
                        <SellerFormField label="최대 구매 수량" hint="고객 1명이 구매할 수 있는 최대 수량">
                          <input required type="number" min="1" value={convertForm.maxPurchaseQuantity} onChange={(event) => setConvertForm({ ...convertForm, maxPurchaseQuantity: event.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 3" />
                        </SellerFormField>
                        <SellerFormField label="판매 시작 일시" hint="타임딜이 고객에게 공개되는 시점">
                          <input required type="datetime-local" value={convertForm.startAt} onChange={(event) => setConvertForm({ ...convertForm, startAt: event.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                        </SellerFormField>
                        <SellerFormField label="판매 종료 일시" hint="타임딜이 자동으로 종료되는 시점">
                          <input required type="datetime-local" value={convertForm.endAt} onChange={(event) => setConvertForm({ ...convertForm, endAt: event.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                        </SellerFormField>
                        <SellerFormField label="재고 부족 기준" hint="남은 수량이 이 값 이하이면 마감 임박 표시">
                          <input required type="number" min="0" value={convertForm.lowStockThreshold} onChange={(event) => setConvertForm({ ...convertForm, lowStockThreshold: event.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="예: 5" />
                        </SellerFormField>
                        <button disabled={mutations.convert.isPending} className="rounded-lg bg-orange-500 px-3 py-2 text-sm font-bold text-white sm:col-span-3">{mutations.convert.isPending ? '바꾸는 중' : '타임딜로 바꾸기'}</button>
                      </form>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {mutations.uploadImage.isError && <p className="text-xs text-red-600">이미지를 올리지 못했어요. 10MB 이하 JPEG, PNG, WEBP 파일인지 확인해 주세요.</p>}
      {mutations.updateStatus.isError && <p role="alert" className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-800">판매를 시작하지 못했어요. 이미지를 올렸는지, 재고가 1개 이상인지 확인해 주세요.</p>}
    </section>
  )
}

function SellerStockManagement() {
  const stocksQuery = useSellerStocks()
  const mutations = useSellerProductMutations()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [quantity, setQuantity] = useState('')
  const [stockMessage, setStockMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const stocks = stocksQuery.data?.content ?? []
  return (
    <section className="mt-8">
      {sellerMutationPending(mutations) && <SellerActionOverlay />}
      <div><h2 className="font-bold text-slate-950">일반 상품 재고 관리</h2><p className="mt-1 text-sm text-slate-500">일반 상품의 총 재고를 수정해요. 타임딜 재고는 타임딜별 재고 관리에서 별도로 조정해요.</p></div>
      {stockMessage && <div role="status" className={`rounded-xl border px-4 py-3 text-sm font-semibold ${stockMessage.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{stockMessage.text}</div>}
      {stocksQuery.isPending && <div className="mt-4 h-48 animate-pulse rounded-2xl bg-slate-200" />}
      {stocksQuery.isError && <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">재고 목록을 불러오지 못했어요.</div>}
      {!stocksQuery.isPending && !stocksQuery.isError && stocks.length === 0 && <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">관리할 재고가 없어요.</div>}
      {stocks.length > 0 && <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">상품 ID</th><th className="px-5 py-3">총 재고</th><th className="px-5 py-3">판매 가능</th><th className="px-5 py-3">상태</th><th className="px-5 py-3">관리</th></tr></thead><tbody className="divide-y divide-slate-100">{stocks.map((stock) => <tr key={stock.stockId}><td className="px-5 py-4 font-mono text-xs">{stock.productId}</td><td className="px-5 py-4">{stock.totalQuantity}개</td><td className="px-5 py-4">{stock.availableQuantity}개</td><td className="px-5 py-4"><StatusBadge tone={stock.status === 'AVAILABLE' ? 'green' : 'orange'}>{stockStatusLabel(stock.status)}</StatusBadge></td><td className="px-5 py-4">{editingId === stock.productId ? <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setStockMessage(null); mutations.updateStock.mutate({ productId: stock.productId, totalQuantity: Number(quantity) }, { onSuccess: () => { setEditingId(null); setStockMessage({ type: 'success', text: '일반 상품 재고를 수정했어요.' }) }, onError: (error) => setStockMessage({ type: 'error', text: sellerActionErrorMessage(error, '일반 상품 재고 수정에 실패했어요. 판매 가능 수량과 상품 상태를 확인해 주세요.') }) }) }}><input required type="number" min="0" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="w-24 rounded-lg border border-slate-200 px-2 py-1.5 text-sm" /><button className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white">저장</button></form> : <button type="button" onClick={() => { setEditingId(stock.productId); setQuantity(String(stock.totalQuantity)); setStockMessage(null) }} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">수량 수정</button>}</td></tr>)}</tbody></table></div>}
    </section>
  )
}

type SellerTimeDealEditValues = {
  name: string
  description: string
  productGrade: string
  origin: string
  harvestedDate: string
  originalPrice: string
  discountRate: string
  startAt: string
  endAt: string
  maxPurchaseQuantity: string
}

function SellerTimeDealFullEditForm({
  values,
  update,
  onSubmit,
  onClose,
  isPending,
  isError,
}: {
  values: SellerTimeDealEditValues
  update: (field: string, value: string) => void
  onSubmit: () => void
  onClose: () => void
  isPending: boolean
  isError: boolean
}) {
  return (
    <form
      className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:grid-cols-2"
      onSubmit={(event) => { event.preventDefault(); onSubmit() }}
    >
      <div className="flex items-center justify-between sm:col-span-2">
        <div>
          <h3 className="font-bold text-slate-950">타임딜 수정</h3>
          <p className="mt-1 text-xs text-slate-500">오픈 전에만 고칠 수 있어요.</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-slate-600">취소</button>
      </div>
      <SellerFormField label="타임딜 상품명" className="sm:col-span-2"><input required value={values.name} onChange={(event) => update('name', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="상품 등급"><select value={values.productGrade} onChange={(event) => update('productGrade', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="NORMAL">일반</option><option value="UGLY">못난이</option></select></SellerFormField>
      <SellerFormField label="원산지"><input required value={values.origin} onChange={(event) => update('origin', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="수확일"><input required type="date" value={values.harvestedDate} onChange={(event) => update('harvestedDate', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="정가"><input required type="number" min="0" value={values.originalPrice} onChange={(event) => update('originalPrice', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="할인율"><input required type="number" min="0" step="0.1" value={values.discountRate} onChange={(event) => update('discountRate', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="최대 구매 수량"><input required type="number" min="1" value={values.maxPurchaseQuantity} onChange={(event) => update('maxPurchaseQuantity', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="판매 시작"><input required type="datetime-local" value={values.startAt} onChange={(event) => update('startAt', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="판매 종료"><input required type="datetime-local" value={values.endAt} onChange={(event) => update('endAt', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      <SellerFormField label="설명" className="sm:col-span-2"><textarea required value={values.description} onChange={(event) => update('description', event.target.value)} className="min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField>
      {isError && <p className="text-xs text-red-600 sm:col-span-2">타임딜을 고치지 못했어요. 입력한 내용과 판매 기간을 확인해 주세요.</p>}
      <button disabled={isPending} className="rounded-lg bg-emerald-700 py-2.5 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">{isPending ? '저장하는 중' : '수정 내용 저장'}</button>
    </form>
  )
}

function SellerTimeDealManagement() {
  const mutations = useSellerProductMutations()
  const timeDealsQuery = useSellerTimeDeals()
  const [showCreate, setShowCreate] = useState(false)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({ name: '', description: '', productGrade: 'NORMAL', origin: '', harvestedDate: '', originalPrice: '', discountRate: '', startAt: '', endAt: '', maxPurchaseQuantity: '' })
  const [successMessage, setSuccessMessage] = useState('')
  const [form, setForm] = useState({ name: '', description: '', productGrade: 'NORMAL' as 'NORMAL' | 'UGLY', origin: '', harvestedDate: sellerLocalDate(), originalPrice: '', discountRate: '20', startAt: defaultSellerStartAt(), endAt: defaultSellerEndAt(), maxPurchaseQuantity: '1', initialQuantity: '', lowStockThreshold: '5' })
  const update = (field: string, value: string) => setForm((current) => ({ ...current, [field]: value }))
  const timeDeals = timeDealsQuery.data?.content ?? []
  const editingDeal = timeDeals.find((deal) => deal.timeDealId === editingId)
  useEffect(() => {
    if (!editingDeal) return
    setEditForm({
      name: editingDeal.name,
      description: editingDeal.description,
      productGrade: editingDeal.productGrade,
      origin: editingDeal.origin,
      harvestedDate: editingDeal.harvestedDate,
      originalPrice: String(editingDeal.originalPrice),
      discountRate: String(editingDeal.discountRate),
      startAt: sellerLocalDateTime(new Date(editingDeal.startAt)),
      endAt: sellerLocalDateTime(new Date(editingDeal.endAt)),
      maxPurchaseQuantity: String(editingDeal.maxPurchaseQuantity),
    })
  }, [editingDeal])
  const updateEdit = (field: string, value: string) => setEditForm((current) => ({ ...current, [field]: value }))
  return (
    <section className="mt-8 space-y-5">
      {sellerMutationPending(mutations) && <SellerActionOverlay />}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="font-bold text-slate-950">타임딜 관리</h2><p className="mt-1 text-sm text-slate-500">오픈 전 타임딜만 수정, 삭제할 수 있어요. 진행 중이면 중지만 돼요.</p></div>
        <button type="button" onClick={() => setShowCreate((current) => !current)} className="rounded-xl bg-orange-500 px-4 py-3 text-sm font-bold text-white hover:bg-orange-600">{showCreate ? '등록 폼 닫기' : '타임딜 등록'}</button>
      </div>
      {successMessage && <div role="status" className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-800">{successMessage}</div>}
      {timeDealsQuery.isPending && <div className="h-40 animate-pulse rounded-2xl bg-slate-200" />}
      {timeDealsQuery.isError && <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">내 타임딜 목록을 불러오지 못했어요.</div>}
      {!timeDealsQuery.isPending && !timeDealsQuery.isError && timeDeals.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">아직 등록한 타임딜이 없어요. 오른쪽 위 타임딜 등록으로 시작해 보세요.</div>}
      {timeDeals.length > 0 && <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">상품명</th><th className="px-5 py-3">상태</th><th className="px-5 py-3">가격</th><th className="px-5 py-3">재고</th><th className="px-5 py-3">판매 기간</th><th className="px-5 py-3">관리</th></tr></thead><tbody className="divide-y divide-slate-100">{timeDeals.map((deal) => <Fragment key={deal.timeDealId}><tr><td className="px-5 py-4 font-semibold"><div className="flex items-center gap-3"><div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-orange-50">{deal.imageUrl ? <img src={deal.imageUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-orange-300" aria-label="이미지 없음"><Icon name="leaf" /></div>}</div><div className="min-w-0"><p className="truncate">{deal.name}</p><div className="mt-1 font-mono text-[10px] text-slate-400">{deal.timeDealId}</div></div></div></td><td className="px-5 py-4"><StatusBadge tone={deal.status === 'ACTIVE' ? 'green' : deal.status === 'STOPPED' ? 'red' : 'orange'}>{timeDealStatusLabel(deal.status)}</StatusBadge></td><td className="px-5 py-4">{deal.dealPrice.toLocaleString('ko-KR')}원<div className="text-xs text-slate-400">할인율 {deal.discountRate}%</div></td><td className="px-5 py-4">{deal.stock.availableQuantity}개<div className="text-xs text-slate-400">예약 {deal.stock.reservedQuantity}, 판매 {deal.stock.soldQuantity}</div></td><td className="px-5 py-4 text-xs">{new Date(deal.startAt).toLocaleString('ko-KR')}<br />~ {new Date(deal.endAt).toLocaleString('ko-KR')}</td><td className="px-5 py-4"><div className="flex flex-wrap gap-2">{deal.status === 'SCHEDULED' && <><button type="button" onClick={() => setEditingId(editingId === deal.timeDealId ? null : deal.timeDealId)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold">수정</button><label className="cursor-pointer whitespace-nowrap rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 focus-within:ring-2 focus-within:ring-emerald-400">{mutations.uploadTimeDealImage.isPending && mutations.uploadTimeDealImage.variables?.timeDealId === deal.timeDealId ? '올리는 중' : '이미지 등록'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) mutations.uploadTimeDealImage.mutate({ timeDealId: deal.timeDealId, file }); event.target.value = '' }} /></label></>}{deal.status === 'ACTIVE' && <button type="button" onClick={() => mutations.stopTimeDeal.mutate(deal.timeDealId)} className="rounded-lg bg-orange-100 px-3 py-2 text-xs font-bold text-orange-700">중지</button>}{deal.status === 'SCHEDULED' && <button type="button" onClick={() => { if (window.confirm('이 타임딜을 삭제할까요?')) mutations.deleteTimeDeal.mutate(deal.timeDealId) }} className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">삭제</button>}</div></td></tr></Fragment>)}</tbody></table></div>}
      {showCreate && <form className="grid gap-3 rounded-2xl border border-orange-100 bg-orange-50 p-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); mutations.createTimeDealWithImage.mutate({ input: { name: form.name, description: form.description, productGrade: form.productGrade, origin: form.origin, harvestedDate: form.harvestedDate, originalPrice: Number(form.originalPrice), discountRate: Number(form.discountRate), startAt: new Date(form.startAt).toISOString(), endAt: new Date(form.endAt).toISOString(), maxPurchaseQuantity: Number(form.maxPurchaseQuantity), initialQuantity: Number(form.initialQuantity), lowStockThreshold: Number(form.lowStockThreshold) }, file: imageFile ?? undefined }, { onSuccess: (result) => { setSuccessMessage(`타임딜을 만들었어요.${imageFile ? ' 이미지도 올렸어요.' : ''} (${result.timeDealId.slice(-8)})`); setImageFile(null); setForm((current) => ({ ...current, name: '', description: '', originalPrice: '', initialQuantity: '' })); setShowCreate(false) } }) }}>
        <div className="sm:col-span-2"><h3 className="font-bold text-slate-950">타임딜 등록</h3><p className="mt-1 text-xs text-slate-500">일반 상품과 따로 관리하는 타임딜이에요. 일반 상품을 타임딜로 바꾸려면 상품 관리의 타임딜 전환을 쓰세요.</p></div>
        <SellerFormField label="타임딜 상품명"><input required value={form.name} onChange={(event) => update('name', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="원산지"><input required value={form.origin} onChange={(event) => update('origin', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="타임딜 설명"><textarea value={form.description} onChange={(event) => update('description', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="상품 품질"><select value={form.productGrade} onChange={(event) => update('productGrade', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="NORMAL">일반 품질</option><option value="UGLY">못난이 상품</option></select></SellerFormField><SellerFormField label="수확일"><input required type="date" value={form.harvestedDate} onChange={(event) => update('harvestedDate', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="정가"><input required type="number" min="0" value={form.originalPrice} onChange={(event) => update('originalPrice', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="할인율"><input required type="number" min="0" step="0.1" value={form.discountRate} onChange={(event) => update('discountRate', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="초기 타임딜 재고"><input required type="number" min="1" value={form.initialQuantity} onChange={(event) => update('initialQuantity', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="최대 구매 수량"><input required type="number" min="1" value={form.maxPurchaseQuantity} onChange={(event) => update('maxPurchaseQuantity', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="재고 부족 기준"><input required type="number" min="0" value={form.lowStockThreshold} onChange={(event) => update('lowStockThreshold', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="판매 시작 일시"><input required type="datetime-local" value={form.startAt} onChange={(event) => update('startAt', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="판매 종료 일시"><input required type="datetime-local" value={form.endAt} onChange={(event) => update('endAt', event.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></SellerFormField><SellerFormField label="대표 이미지"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImageFile(event.target.files?.[0] ?? null)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" /></SellerFormField>
        {mutations.createTimeDealWithImage.isError && <p className="sm:col-span-2 text-xs text-red-600">{errorMessage(mutations.createTimeDealWithImage.error, '타임딜을 만들지 못했어요. 판매 기간이 지금보다 뒤인지 확인해 주세요.')}</p>}<button disabled={mutations.createTimeDealWithImage.isPending} className="sm:col-span-2 rounded-lg bg-orange-500 py-2.5 text-sm font-bold text-white disabled:opacity-50">{mutations.createTimeDealWithImage.isPending ? '만드는 중' : '타임딜 만들기'}</button>
      </form>}
      {editingDeal && (
        <SellerTimeDealFullEditForm
          values={editForm}
          update={updateEdit}
          onClose={() => setEditingId(null)}
          isPending={mutations.updateTimeDeal.isPending}
          isError={mutations.updateTimeDeal.isError}
          onSubmit={() => {
            mutations.updateTimeDeal.mutate({
              timeDealId: editingDeal.timeDealId,
              input: {
                name: editForm.name,
                description: editForm.description,
                productGrade: editForm.productGrade as 'NORMAL' | 'UGLY',
                origin: editForm.origin,
                harvestedDate: editForm.harvestedDate,
                originalPrice: Number(editForm.originalPrice),
                discountRate: Number(editForm.discountRate),
                startAt: new Date(editForm.startAt).toISOString(),
                endAt: new Date(editForm.endAt).toISOString(),
                maxPurchaseQuantity: Number(editForm.maxPurchaseQuantity),
              },
            }, { onSuccess: () => setEditingId(null) })
          }}
        />
      )}
    </section>
  )
}

function SellerTimeDealStockManagement() {
  const mutations = useSellerProductMutations()
  const stocksQuery = useSellerTimeDeals()
  const stocks = stocksQuery.data?.content ?? []
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingAction, setEditingAction] = useState<'adjust' | 'transfer'>('adjust')
  const [quantity, setQuantity] = useState('')
  const [stockMessage, setStockMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const submitStockAction = (deal: (typeof stocks)[number]) => {
    const amount = Number(quantity)
    setStockMessage(null)

    if (editingAction === 'transfer') {
      if (!deal.productId) {
        setStockMessage({ type: 'error', text: '일반 상품에서 바꾼 타임딜만 재고를 옮겨 올 수 있어요.' })
        return
      }
      mutations.transferTimeDealStock.mutate(
        { timeDealId: deal.timeDealId, productId: deal.productId, quantity: amount },
        {
          onSuccess: () => {
            setEditingId(null)
            setStockMessage({ type: 'success', text: '일반 상품 재고를 타임딜로 옮겼어요.' })
          },
          onError: (error) =>
            setStockMessage({
              type: 'error',
              text: sellerActionErrorMessage(error, '일반 상품 재고 이관에 실패했어요. 이관 수량과 타임딜 상태를 확인해 주세요.'),
            }),
        },
      )
      return
    }

    mutations.adjustTimeDealStock.mutate(
      { timeDealId: deal.timeDealId, quantity: amount },
      {
        onSuccess: () => {
          setEditingId(null)
          setStockMessage({ type: 'success', text: '타임딜 재고를 바꿨어요.' })
        },
        onError: (error) =>
          setStockMessage({
            type: 'error',
            text: sellerActionErrorMessage(error, '타임딜 재고 조정에 실패했어요. 조정 수량과 타임딜 상태를 확인해 주세요.'),
          }),
      },
    )
  }

  return (
    <section className="mt-8 space-y-5">
      <div>
        <h2 className="font-bold text-slate-950">타임딜 재고 관리</h2>
        <p className="mt-1 text-sm text-slate-500">오픈 전 타임딜만 재고를 바꾸거나 일반 상품 재고를 옮겨 올 수 있어요.</p>
      </div>
      {sellerMutationPending(mutations) && <SellerActionOverlay />}
      {stockMessage && <div role="status" className={`rounded-xl border px-4 py-3 text-sm font-semibold ${stockMessage.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{stockMessage.text}</div>}
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="font-bold text-slate-950">타임딜별 재고 현황</h3>
          <p className="mt-1 text-xs text-slate-500">판매 가능, 예약, 판매 완료 수량을 타임딜 단위로 관리해요.</p>
        </div>
        {stocksQuery.isPending && <div className="p-10 text-center text-sm text-slate-500">재고를 불러오는 중이에요.</div>}
        {stocksQuery.isError && <div className="p-10 text-center text-sm text-red-600">타임딜 재고를 불러오지 못했어요.</div>}
        {!stocksQuery.isPending && !stocksQuery.isError && stocks.length === 0 && <div className="p-10 text-center text-sm text-slate-500">관리할 타임딜 재고가 없어요.</div>}
        {stocks.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr><th className="px-5 py-3">타임딜 ID</th><th className="px-5 py-3">상태</th><th className="px-5 py-3">판매 가능</th><th className="px-5 py-3">예약</th><th className="px-5 py-3">판매 완료</th><th className="px-5 py-3">관리</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stocks.map((deal) => (
                  <tr key={deal.timeDealId}>
                    <td className="px-5 py-4 font-mono text-xs">{deal.timeDealId}</td>
                    <td className="px-5 py-4">
                      <StatusBadge tone={deal.status === 'SCHEDULED' ? 'blue' : deal.status === 'ACTIVE' ? 'green' : 'slate'}>
                        {timeDealStatusLabel(deal.status)}
                      </StatusBadge>
                    </td>
                    <td className="px-5 py-4">{deal.stock.availableQuantity}개</td>
                    <td className="px-5 py-4">{deal.stock.reservedQuantity}개</td>
                    <td className="px-5 py-4">{deal.stock.soldQuantity}개</td>
                    <td className="px-5 py-4">
                      {editingId === deal.timeDealId && deal.status === 'SCHEDULED' ? (
                        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); submitStockAction(deal) }}>
                          <input required type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="w-24 rounded-lg border border-slate-200 px-2 py-1.5" placeholder="수량" />
                          <button className="rounded-lg bg-orange-500 px-3 py-2 text-xs font-bold text-white">{editingAction === 'transfer' ? '이관' : '조정'}</button>
                          <button type="button" onClick={() => setEditingId(null)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold">취소</button>
                        </form>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={deal.status !== 'SCHEDULED'} onClick={() => { setEditingId(deal.timeDealId); setEditingAction('adjust'); setQuantity(''); setStockMessage(null) }} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40">재고 조정</button>
                          <button type="button" disabled={deal.status !== 'SCHEDULED' || !deal.productId} title={!deal.productId ? '일반 상품과 연결된 타임딜만 이관할 수 있어요.' : undefined} onClick={() => { setEditingId(deal.timeDealId); setEditingAction('transfer'); setQuantity(''); setStockMessage(null) }} className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">일반 상품에서 이관</button>
                          {deal.status !== 'SCHEDULED' && <span className="self-center text-xs text-slate-400">판매 예정 상태에서만 관리 가능</span>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

function useTableLabels() {
  // 모바일에서 표를 카드처럼 쌓을 때 각 칸 앞에 머리글을 붙인다 (index.css의 .dash-tables)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const label = () => {
      root.querySelectorAll('table').forEach((table) => {
        const heads = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '')
        if (heads.length === 0) return
        table.querySelectorAll('tbody tr').forEach((row) => {
          const cells = Array.from(row.children)
          if (cells.length !== heads.length) return
          cells.forEach((cell, index) => {
            if (heads[index] && cell.getAttribute('data-label') !== heads[index]) cell.setAttribute('data-label', heads[index])
          })
        })
      })
    }
    label()
    const observer = new MutationObserver(label)
    observer.observe(root, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])
  return ref
}

function DashboardLayout({ children, role }: { children: ReactNode; role: 'seller' | 'admin' }) {
  const seller = role === 'seller'
  const navigate = useNavigate()
  const tablesRef = useTableLabels()
  const links = seller
    ? [
        ['/seller', '대시보드'],
        ['/seller/orders', '주문, 배송'],
        ['/seller/refunds', '환불'],
        ['/seller/products', '상품'],
        ['/seller/stocks', '재고'],
        ['/seller/time-deals', '타임딜'],
        ['/seller/time-deals/stocks', '타임딜 재고'],
        ['/seller/settlements', '정산'],
      ]
    : [
        ['/admin', '할 일'],
        ['/admin/sellers', '판매자 승인'],
        ['/admin/settlements', '정산'],
        ['/admin/orders', '배송, 환불'],
        ['/admin/products', '상품'],
        ['/admin/stocks', '재고'],
      ]
  const linkClass = (isActive: boolean) =>
    `block whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-semibold ${isActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-50'}`
  return (
    <div className="min-h-screen bg-slate-50">
      <DemoBar />
      <header className="border-b border-slate-200 bg-white">
        <div className="flex h-16 items-center justify-between gap-3 px-5 sm:px-8">
          <Link to="/" className="text-xl font-black text-emerald-700">
            parut<span className="text-orange-500">.</span>
          </Link>
          <div className="flex items-center gap-3 whitespace-nowrap">
            <StatusBadge tone={seller ? 'green' : 'blue'}>
              {seller ? '판매자 센터' : '관리자'}
            </StatusBadge>
            <Link to="/" className="hidden text-sm font-semibold text-slate-500 hover:text-slate-900 sm:inline">
              서비스 보기
            </Link>
            <button
              type="button"
              className="text-sm font-semibold text-slate-500 hover:text-slate-900"
              onClick={async () => {
                await logout()
                notifyAuthChange()
                navigate(seller ? '/seller/login' : '/admin/login')
              }}
            >
              로그아웃
            </button>
          </div>
        </div>
        <nav aria-label={seller ? '판매자 메뉴' : '관리자 메뉴'} className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3 py-2 md:hidden">
          {links.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === `/${role}` || to === '/seller/time-deals'} className={({ isActive }) => linkClass(isActive)}>
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      <div className="mx-auto flex max-w-7xl">
        <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-white px-4 py-8 md:block">
          <nav aria-label={seller ? '판매자 메뉴' : '관리자 메뉴'} className="space-y-1">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === `/${role}` || to === '/seller/time-deals'} className={({ isActive }) => linkClass(isActive)}>
                {label}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main ref={tablesRef} className="dash-tables min-w-0 flex-1 p-5 sm:p-8">{children}</main>
      </div>
    </div>
  )
}

function AdminProductManagement() {

  const productsQuery = useProducts({ size: 50 })
  const activeTimeDealsQuery = useTimeDeals({ status: 'ACTIVE', size: 50 })
  const scheduledTimeDealsQuery = useTimeDeals({ status: 'SCHEDULED', size: 50 })
  const products = productsQuery.data?.content ?? []
  const timeDeals = [...(activeTimeDealsQuery.data?.content ?? []), ...(scheduledTimeDealsQuery.data?.content ?? [])]

  return (
    <section className="mt-8 space-y-5">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-bold">일반 상품</h2>
          <p className="mt-1 text-sm text-slate-500">구매자에게 보이는 판매 중 상품이에요.</p>
        </div>
        {productsQuery.isPending && <div className="h-40 animate-pulse bg-slate-50" />}
        {productsQuery.isError && <p className="p-10 text-center text-sm text-red-600">일반 상품을 불러오지 못했어요.</p>}
        {!productsQuery.isPending && !productsQuery.isError && products.length === 0 && <p className="p-10 text-center text-sm text-slate-500">조회되는 일반 상품이 없어요.</p>}
        {products.length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">상품</th><th className="px-5 py-3">카테고리</th><th className="px-5 py-3">판매가</th><th className="px-5 py-3">상품 ID</th></tr></thead><tbody className="divide-y divide-slate-100">{products.map((product) => <tr key={product.productId}><td className="px-5 py-4 font-semibold">{product.name}</td><td className="px-5 py-4 text-slate-500">{categoryLabel(product.category)}</td><td className="px-5 py-4">{money(product.price)}</td><td className="px-5 py-4 font-mono text-xs">{product.productId}</td></tr>)}</tbody></table></div>}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-bold">타임딜 상품</h2><p className="mt-1 text-sm text-slate-500">진행 중이거나 오픈 예정인 타임딜을 따로 모아 볼 수 있어요.</p></div>
        {activeTimeDealsQuery.isPending || scheduledTimeDealsQuery.isPending ? <div className="h-40 animate-pulse bg-slate-50" /> : activeTimeDealsQuery.isError || scheduledTimeDealsQuery.isError ? <p className="p-10 text-center text-sm text-red-600">타임딜 상품을 불러오지 못했어요.</p> : timeDeals.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">조회되는 타임딜 상품이 없어요.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">상품</th><th className="px-5 py-3">상태</th><th className="px-5 py-3">판매가</th><th className="px-5 py-3">판매 가능</th><th className="px-5 py-3">판매 기간</th></tr></thead><tbody className="divide-y divide-slate-100">{timeDeals.map((deal) => <tr key={deal.timeDealId}><td className="px-5 py-4 font-semibold">{deal.name}</td><td className="px-5 py-4"><StatusBadge tone={deal.status === 'ACTIVE' ? 'green' : 'orange'}>{timeDealStatusLabel(deal.status)}</StatusBadge></td><td className="px-5 py-4">{money(deal.dealPrice)}</td><td className="px-5 py-4">{deal.stock.availableQuantity}개</td><td className="px-5 py-4 text-xs text-slate-500">{new Date(deal.startAt).toLocaleString('ko-KR')}<br />~ {new Date(deal.endAt).toLocaleString('ko-KR')}</td></tr>)}</tbody></table></div>}
      </div>
    </section>
  )
}

function shortId(id: string | null | undefined) {
  return id ? id.slice(-8) : '-'
}

function formatDateTime(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'
}

function refundStatusLabel(status: Refund['status']) {
  return { REQUESTED: '환불 요청', APPROVED: '승인', REJECTED: '거절', CANCELED: '요청 취소' }[status]
}

function refundStatusTone(status: Refund['status']): 'orange' | 'green' | 'red' | 'slate' {
  return status === 'REQUESTED' ? 'orange' : status === 'APPROVED' ? 'green' : status === 'REJECTED' ? 'red' : 'slate'
}

function AdminOrderRefundManagement() {
  const [deliveryStatus, setDeliveryStatus] = useState<Delivery['status'] | ''>('')
  const [refundStatus, setRefundStatus] = useState<Refund['status'] | ''>('REQUESTED')
  const deliveriesQuery = useAdminDeliveries({ status: deliveryStatus || undefined })
  const refundsQuery = useAdminRefunds({ status: refundStatus || undefined })
  const deliveries = deliveriesQuery.data?.content ?? []
  const refunds = refundsQuery.data?.content ?? []
  const selectClass = 'rounded-lg border border-slate-200 px-3 py-2 text-sm'

  return (
    <section className="mt-8 space-y-5">
      <p className="rounded-xl bg-white px-4 py-3 text-sm text-slate-500 ring-1 ring-slate-200">
        배송 시작과 환불 승인, 거절은 판매자가 해요. 관리자는 전체 흐름을 볼 수 있어요.
      </p>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-bold">배송</h2>
            <p className="mt-1 text-xs text-slate-500">{deliveriesQuery.data ? `${deliveriesQuery.data.pageInfo.totalElements}건` : ' '}</p>
          </div>
          <select aria-label="배송 상태" value={deliveryStatus} onChange={(event) => setDeliveryStatus(event.target.value as Delivery['status'] | '')} className={selectClass}>
            <option value="">전체</option><option value="PREPARING">배송 준비</option><option value="SHIPPED">배송 중</option><option value="DELIVERED">배송 완료</option>
          </select>
        </div>
        {deliveriesQuery.isPending ? <div className="h-40 animate-pulse bg-slate-50" /> : deliveriesQuery.isError ? <p className="p-10 text-center text-sm text-red-600">배송 목록을 불러오지 못했어요.</p> : deliveries.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">해당하는 배송이 없어요.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">주문</th><th className="px-5 py-3">판매자</th><th className="px-5 py-3">상태</th><th className="px-5 py-3">송장</th><th className="px-5 py-3">출발</th><th className="px-5 py-3">도착</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {deliveries.map((delivery) => (
                  <tr key={delivery.deliveryId}>
                    <td className="px-5 py-4 font-mono text-xs">{shortId(delivery.orderId)}</td>
                    <td className="px-5 py-4 font-mono text-xs">{shortId(delivery.sellerId)}</td>
                    <td className="px-5 py-4"><StatusBadge tone={deliveryStatusTone(delivery.status)}>{deliveryStatusLabel(delivery.status)}</StatusBadge></td>
                    <td className="px-5 py-4 font-mono text-xs">{delivery.trackingNumber ?? '-'}</td>
                    <td className="px-5 py-4 text-xs text-slate-500">{formatDateTime(delivery.shippedAt)}</td>
                    <td className="px-5 py-4 text-xs text-slate-500">{formatDateTime(delivery.deliveredAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-bold">환불</h2>
            <p className="mt-1 text-xs text-slate-500">{refundsQuery.data ? `${refundsQuery.data.pageInfo.totalElements}건` : ' '}</p>
          </div>
          <select aria-label="환불 상태" value={refundStatus} onChange={(event) => setRefundStatus(event.target.value as Refund['status'] | '')} className={selectClass}>
            <option value="">전체</option><option value="REQUESTED">환불 요청</option><option value="APPROVED">승인</option><option value="REJECTED">거절</option><option value="CANCELED">요청 취소</option>
          </select>
        </div>
        {refundsQuery.isPending ? <div className="h-40 animate-pulse bg-slate-50" /> : refundsQuery.isError ? <p className="p-10 text-center text-sm text-red-600">환불 목록을 불러오지 못했어요.</p> : refunds.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">해당하는 환불이 없어요.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">요청일</th><th className="px-5 py-3">상태</th><th className="px-5 py-3">금액</th><th className="px-5 py-3">사유</th><th className="px-5 py-3">판매자</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {refunds.map((refund) => (
                  <tr key={refund.refundId}>
                    <td className="px-5 py-4 text-xs text-slate-500">{formatDateTime(refund.requestedAt)}</td>
                    <td className="px-5 py-4"><StatusBadge tone={refundStatusTone(refund.status)}>{refundStatusLabel(refund.status)}</StatusBadge></td>
                    <td className="px-5 py-4 font-semibold">{money(refund.refundAmount)}</td>
                    <td className="px-5 py-4 text-slate-600">{refund.reason}{refund.rejectionReason && <span className="mt-1 block text-xs text-red-600">거절 사유: {refund.rejectionReason}</span>}</td>
                    <td className="px-5 py-4 font-mono text-xs">{shortId(refund.sellerId)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

function AdminStockManagement() {

  const stocksQuery = useSellerStocks(1, 50)
  const stocks = stocksQuery.data?.content ?? []

  return (
    <section className="mt-8 space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold">일반 상품 재고</h2>
        <p className="mt-1 text-sm text-slate-500">관리자 권한으로 전체 일반 상품의 재고 현황을 볼 수 있어요.</p>
        {stocksQuery.isPending && <div className="mt-5 h-40 animate-pulse rounded-xl bg-slate-100" />}
        {stocksQuery.isError && <p className="mt-5 text-sm text-red-600">일반 상품 재고를 불러오지 못했어요.</p>}
        {!stocksQuery.isPending && !stocksQuery.isError && stocks.length === 0 && <p className="mt-5 rounded-xl bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">조회할 일반 상품 재고가 없어요.</p>}
        {stocks.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr><th className="px-5 py-3">상품 ID</th><th className="px-5 py-3">총 재고</th><th className="px-5 py-3">판매 가능</th><th className="px-5 py-3">상태</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stocks.map((stock) => (
                  <tr key={stock.stockId}>
                    <td className="px-5 py-4 font-mono text-xs">{stock.productId}</td>
                    <td className="px-5 py-4">{stock.totalQuantity}개</td>
                    <td className="px-5 py-4">{stock.availableQuantity}개</td>
                    <td className="px-5 py-4"><StatusBadge tone={stock.status === 'AVAILABLE' ? 'green' : 'orange'}>{stockStatusLabel(stock.status)}</StatusBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

function DashboardPage({
  role,
  section = 'dashboard',
}: {
  role: 'seller' | 'admin'
  section?: string
}) {
  const seller = role === 'seller'
  const onDashboard = section === 'dashboard'
  const sellerProductsQuery = useSellerProducts({ status: 'ON_SALE', size: 50 }, seller && onDashboard)
  const sellerSettlementsQuery = useSellerSettlements('COMPLETED', seller && onDashboard)
  const preparingQuery = useSellerDeliveries({ status: 'PREPARING', size: 50 }, seller && onDashboard)
  const sellerRefundsQuery = useRefunds(seller && onDashboard, 'REQUESTED')
  const applicationsQuery = useSellerApplications('', 0, !seller && onDashboard)
  const pendingSettlementsQuery = useQuery({
    queryKey: ['admin', 'settlements', 'PENDING', 'count'],
    queryFn: () => getAdminSettlements('PENDING', 0),
    enabled: !seller && onDashboard,
  })
  const adminRefundsQuery = useAdminRefunds({ status: 'REQUESTED', size: 1 }, !seller && onDashboard)
  const adminPreparingQuery = useAdminDeliveries({ status: 'PREPARING', size: 1 }, !seller && onDashboard)
  const currentDate = new Date()
  const currentMonthSettlementAmount = (sellerSettlementsQuery.data?.content ?? [])
    .filter((settlement) => {
      if (!settlement.settledAt) return false
      const settledAt = new Date(settlement.settledAt)
      return settledAt.getFullYear() === currentDate.getFullYear() && settledAt.getMonth() === currentDate.getMonth()
    })
    .reduce((total, settlement) => total + settlement.settlementAmount, 0)
  const countOf = (query: { isPending: boolean; isError: boolean }, value: string) =>
    query.isPending ? '…' : query.isError ? '-' : value
  const cursorCount = (data?: { content: unknown[]; pageInfo: { hasNext: boolean } }) =>
    `${data?.content.length ?? 0}${data?.pageInfo.hasNext ? '+' : ''}건`
  const pendingApplications = (applicationsQuery.data?.content ?? []).filter((application) => application.status === 'PENDING').length

  const cards: Array<{ label: string; value: string; note: string; to: string }> = seller
    ? [
        { label: '배송 시작할 주문', value: countOf(preparingQuery, cursorCount(preparingQuery.data)), note: '결제 완료, 배송 준비 중', to: '/seller/orders' },
        { label: '답할 환불 요청', value: countOf(sellerRefundsQuery, cursorCount(sellerRefundsQuery.data)), note: '승인하거나 거절해 주세요', to: '/seller/refunds' },
        { label: '판매 중 상품', value: countOf(sellerProductsQuery, `${sellerProductsQuery.data?.pageInfo.totalElements ?? 0}개`), note: '일반 상품 기준', to: '/seller/products' },
        { label: '이번 달 정산 완료', value: countOf(sellerSettlementsQuery, money(currentMonthSettlementAmount)), note: '구매 확정된 주문 기준', to: '/seller/settlements' },
      ]
    : [
        { label: '판매자 승인 대기', value: countOf(applicationsQuery, `${pendingApplications}건`), note: '최근 신청 10건 중', to: '/admin/sellers' },
        { label: '정산 대기', value: countOf(pendingSettlementsQuery, `${pendingSettlementsQuery.data?.pageInfo.totalElements ?? 0}건`), note: '구매 확정 후 지급 전', to: '/admin/settlements' },
        { label: '환불 요청', value: countOf(adminRefundsQuery, `${adminRefundsQuery.data?.pageInfo.totalElements ?? 0}건`), note: '판매자 답변 전', to: '/admin/orders' },
        { label: '배송 준비', value: countOf(adminPreparingQuery, `${adminPreparingQuery.data?.pageInfo.totalElements ?? 0}건`), note: '판매자 배송 시작 전', to: '/admin/orders' },
      ]
  const titles: Record<string, string> = {
    products: '상품 관리',
    stocks: '재고 관리',
    'time-deals': '타임딜 관리',
    'time-deal-stocks': '타임딜 재고 관리',
    orders: '주문, 배송',
    refunds: '환불 관리',
    sellers: '판매자 승인',
    settlements: seller ? '정산 내역' : '정산',
    'admin-products': '상품 조회',
    'admin-orders': '배송, 환불 조회',
    'admin-stocks': '재고 조회',
  }
  const title = titles[section] ?? (seller ? '오늘 할 일' : '운영 할 일')
  return (
    <DashboardLayout role={role}>
      <h1 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">{title}</h1>
      {onDashboard && (
        <>
          <p className="mt-2 text-sm text-slate-500">
            {seller ? '처리할 일이 있는 메뉴부터 보여 줘요.' : '사람이 처리해야 하는 일만 모았어요.'}
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((card) => (
              <Link key={card.label} to={card.to} className="rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-emerald-300 hover:shadow-sm">
                <p className="text-sm text-slate-500">{card.label}</p>
                <p className="mt-3 text-2xl font-black text-slate-950">{card.value}</p>
                <p className="mt-2 text-xs text-slate-500">{card.note}</p>
              </Link>
            ))}
          </div>
        </>
      )}
      {seller && section === 'products' && <SellerProductManagement />}
      {seller && section === 'stocks' && <SellerStockManagement />}
      {seller && section === 'time-deals' && <SellerTimeDealManagement />}
      {seller && section === 'time-deal-stocks' && <SellerTimeDealStockManagement />}
      {seller && section === 'orders' && <SellerOrderManagement />}
      {seller && section === 'refunds' && <SellerRefundManagement />}
      {seller && section === 'settlements' && <SellerSettlementManagement />}
      {!seller && section === 'admin-products' && <AdminProductManagement />}
      {!seller && section === 'admin-stocks' && <AdminStockManagement />}
      {!seller && section === 'sellers' && <AdminSellerApplications />}
      {!seller && section === 'admin-orders' && <AdminOrderRefundManagement />}
      {!seller && section === 'settlements' && <AdminSettlementManagement />}
    </DashboardLayout>
  )
}

function settlementStatusLabel(status: SettlementStatus) {

  return status === 'PENDING' ? '정산 예정' : '정산 완료'
}

function settlementStatusTone(status: SettlementStatus): 'orange' | 'green' {
  return status === 'PENDING' ? 'orange' : 'green'
}

function SettlementStatusSelect({
  value,
  onChange,
}: {
  value: SettlementStatus
  onChange: (value: SettlementStatus) => void
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value as SettlementStatus)}
      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
    >
      <option value="PENDING">정산 예정</option>
      <option value="COMPLETED">정산 완료</option>
    </select>
  )
}

function SellerSettlementManagement() {
  const [status, setStatus] = useState<SettlementStatus>('PENDING')
  const settlementsQuery = useSellerSettlements(status)
  const settlements = settlementsQuery.data?.content ?? []

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="font-bold">내 정산 내역</h2>
          <p className="mt-1 text-xs text-slate-500">구매 확정된 주문부터 정산 대상이 돼요.</p>
        </div>
        <SettlementStatusSelect value={status} onChange={setStatus} />
      </div>
      {settlementsQuery.isPending && <div className="h-48 animate-pulse bg-slate-50" />}
      {settlementsQuery.isError && <p className="p-10 text-center text-sm text-red-600">정산 목록을 불러오지 못했어요.</p>}
      {!settlementsQuery.isPending && !settlementsQuery.isError && settlements.length === 0 && (
        <p className="p-10 text-center text-sm text-slate-500">조회할 정산 내역이 없어요.</p>
      )}
      {settlements.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3">정산</th>
                <th className="px-5 py-3">주문 상품</th>
                <th className="px-5 py-3">판매 금액</th>
                <th className="px-5 py-3">정산 금액</th>
                <th className="px-5 py-3">상태</th>
                <th className="px-5 py-3">정산 가능일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {settlements.map((settlement) => (
                <tr key={settlement.settlementId}>
                  <td className="px-5 py-4 font-mono text-xs">{shortId(settlement.settlementId)}</td>
                  <td className="px-5 py-4 font-mono text-xs">{shortId(settlement.orderItemId)}</td>
                  <td className="px-5 py-4">{money(settlement.salesAmount)}</td>
                  <td className="px-5 py-4 font-bold">{money(settlement.settlementAmount)}</td>
                  <td className="px-5 py-4"><StatusBadge tone={settlementStatusTone(settlement.status)}>{settlementStatusLabel(settlement.status)}</StatusBadge></td>
                  <td className="px-5 py-4 text-xs text-slate-500">{new Date(settlement.eligibleAt).toLocaleDateString('ko-KR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function AdminSettlementManagement() {
  const [status, setStatus] = useState<SettlementStatus>('PENDING')
  const [page, setPage] = useState(0)
  const [selectedSettlementIds, setSelectedSettlementIds] = useState<string[]>([])
  const [message, setMessage] = useState<{ text: string; tone: 'success' | 'warn' } | null>(null)
  const settlementsQuery = useAdminSettlements(status, page)
  const completeMutation = useCompleteSettlements()
  const settlements = settlementsQuery.data?.content ?? []
  const pageInfo = settlementsQuery.data?.pageInfo
  const selectableSettlements = settlements.filter((settlement) => settlement.status === 'PENDING')
  const allSelected = selectableSettlements.length > 0 && selectableSettlements.every((settlement) => selectedSettlementIds.includes(settlement.settlementId))

  function changeStatus(nextStatus: SettlementStatus) {
    setStatus(nextStatus)
    setPage(0)
    setSelectedSettlementIds([])
  }

  function toggleSettlement(settlementId: string) {
    setSelectedSettlementIds((current) => {
      if (current.includes(settlementId)) return current.filter((id) => id !== settlementId)
      if (current.length >= 50) {
        setMessage({ text: '정산 승인은 최대 50건까지 선택할 수 있어요.', tone: 'warn' })
        return current
      }
      return [...current, settlementId]
    })
  }

  function toggleAllSettlements() {
    if (allSelected) {
      setSelectedSettlementIds([])
      return
    }
    setSelectedSettlementIds(selectableSettlements.slice(0, 50).map((settlement) => settlement.settlementId))
    if (selectableSettlements.length > 50) setMessage({ text: '정산 승인은 최대 50건까지만 선택돼요.', tone: 'warn' })
  }

  function completeSelected() {
    if (selectedSettlementIds.length === 0) return
    completeMutation.mutate(selectedSettlementIds, {
      // 응답은 요청한 정산을 모두 담고 항목마다 처리 결과가 다르므로 건수로 나눠 안내한다.
      onSuccess: (items) => {
        setSelectedSettlementIds([])
        const { total, succeeded, failed } = summarizeCompletion(items)
        if (failed === 0) {
          setMessage({ text: `선택한 ${total}건을 모두 완료 처리했어요.`, tone: 'success' })
          return
        }
        if (succeeded === 0) {
          setMessage({ text: `선택한 ${total}건을 모두 처리하지 못했어요.`, tone: 'warn' })
          return
        }
        setMessage({
          text: `선택한 ${total}건 중 ${succeeded}건을 완료했고 ${failed}건은 처리하지 못했어요.`,
          tone: 'warn',
        })
      },
      onError: () => setMessage({ text: '정산 완료 처리에 실패했어요.', tone: 'warn' }),
    })
  }

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="font-bold">전체 정산</h2>
          <p className="mt-1 text-xs text-slate-500">모든 판매자의 정산 상태와 금액을 볼 수 있어요.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SettlementStatusSelect value={status} onChange={changeStatus} />
          {status === 'PENDING' && (
            <button
              type="button"
              disabled={selectedSettlementIds.length === 0 || completeMutation.isPending}
              onClick={completeSelected}
              className="rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {completeMutation.isPending ? '처리 중' : `선택한 ${selectedSettlementIds.length}건 정산 승인`}
            </button>
          )}
        </div>
      </div>
      {message && (
        <p
          className={`border-b border-slate-100 px-5 py-3 text-sm ${
            message.tone === 'warn' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          {message.text}
        </p>
      )}
      {settlementsQuery.isPending && <div className="h-48 animate-pulse bg-slate-50" />}
      {settlementsQuery.isError && <p className="p-10 text-center text-sm text-red-600">전체 정산 목록을 불러오지 못했어요.</p>}
      {!settlementsQuery.isPending && !settlementsQuery.isError && settlements.length === 0 && (
        <p className="p-10 text-center text-sm text-slate-500">조회할 정산 내역이 없어요.</p>
      )}
      {settlements.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="w-12 px-5 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAllSettlements}
                    disabled={selectableSettlements.length === 0 || completeMutation.isPending}
                    aria-label="정산 전체 선택"
                  />
                </th>
                <th className="px-5 py-3">정산</th>
                <th className="px-5 py-3">판매자</th>
                <th className="px-5 py-3">주문 상품</th>
                <th className="whitespace-nowrap px-5 py-3">판매 금액</th>
                <th className="whitespace-nowrap px-5 py-3">정산 금액</th>
                <th className="whitespace-nowrap px-5 py-3">상태</th>
                <th className="whitespace-nowrap px-5 py-3">생성일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {settlements.map((settlement) => (
                <tr key={settlement.settlementId}>
                  <td className="px-5 py-4">
                    <input
                      type="checkbox"
                      checked={selectedSettlementIds.includes(settlement.settlementId)}
                      onChange={() => toggleSettlement(settlement.settlementId)}
                      disabled={settlement.status !== 'PENDING' || completeMutation.isPending}
                      aria-label={`${money(settlement.settlementAmount)} 정산 선택`}
                    />
                  </td>
                  <td className="px-5 py-4 font-mono text-xs">{shortId(settlement.settlementId)}</td>
                  <td className="px-5 py-4 font-mono text-xs">{shortId(settlement.sellerId)}</td>
                  <td className="px-5 py-4 font-mono text-xs">{shortId(settlement.orderItemId)}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs">{money(settlement.salesAmount)}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs font-bold">{money(settlement.settlementAmount)}</td>
                  <td className="whitespace-nowrap px-5 py-4"><StatusBadge tone={settlementStatusTone(settlement.status)}>{settlementStatusLabel(settlement.status)}</StatusBadge></td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">{new Date(settlement.createdAt).toLocaleDateString('ko-KR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pageInfo && pageInfo.totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4 text-sm">
          <span className="text-slate-500">총 {pageInfo.totalElements}건</span>
          <div className="flex gap-2">
            <button type="button" disabled={page === 0} onClick={() => setPage((current) => current - 1)} className="rounded-lg bg-slate-100 px-3 py-2 font-bold disabled:opacity-40">이전</button>
            <span className="px-2 py-2 text-slate-500">{page + 1} / {pageInfo.totalPages}</span>
            <button type="button" disabled={pageInfo.last} onClick={() => setPage((current) => current + 1)} className="rounded-lg bg-slate-100 px-3 py-2 font-bold disabled:opacity-40">다음</button>
          </div>
        </div>
      )}
    </section>
  )
}

function deliveryStatusLabel(status: Delivery['status']) {
  return status === 'PREPARING' ? '상품 준비 중' : status === 'SHIPPED' ? '배송 중' : '배송 완료'
}

function deliveryStatusTone(status: Delivery['status']): 'green' | 'blue' | 'orange' {
  return status === 'PREPARING' ? 'orange' : status === 'SHIPPED' ? 'blue' : 'green'
}

function SellerOrderManagement() {
  const deliveriesQuery = useSellerDeliveries()
  const startDeliveryMutation = useStartDelivery()
  const [trackingNumbers, setTrackingNumbers] = useState<Record<string, string>>({})
  const [activeDeliveryId, setActiveDeliveryId] = useState<string | null>(null)
  const deliveries = deliveriesQuery.data?.content ?? []

  const startDelivery = (delivery: Delivery) => {
    const trackingNumber = trackingNumbers[delivery.deliveryId]?.trim()
    if (!trackingNumber) return
    setActiveDeliveryId(delivery.deliveryId)
    startDeliveryMutation.mutate(
      { deliveryId: delivery.deliveryId, trackingNumber },
      { onSuccess: () => setTrackingNumbers((current) => ({ ...current, [delivery.deliveryId]: '' })) },
    )
  }

  return (
    <section className="mt-8">
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-bold">배송 작업 목록</h2>
          <p className="mt-1 text-sm text-slate-500">운송장 번호를 넣고 배송을 시작하면 구매자 주문 화면에 바로 반영돼요.</p>
        </div>
        {deliveriesQuery.isPending ? (
          <SellerDeliverySkeleton />
        ) : deliveriesQuery.isError ? (
          <div className="px-5 py-12 text-center text-sm text-red-700">배송 목록을 불러오지 못했어요.</div>
        ) : deliveries.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500">처리할 배송이 없어요.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3">배송</th>
                  <th className="px-5 py-3">상태</th>
                  <th className="px-5 py-3">운송장 번호</th>
                  <th className="px-5 py-3">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deliveries.map((delivery) => {
                  const isStarting = activeDeliveryId === delivery.deliveryId && startDeliveryMutation.isPending
                  return (
                    <tr key={delivery.deliveryId}>
                      <td className="px-5 py-4 font-mono text-xs">{shortId(delivery.deliveryId)}</td>
                      <td className="px-5 py-4">
                        <StatusBadge tone={deliveryStatusTone(delivery.status)}>
                          {deliveryStatusLabel(delivery.status)}
                        </StatusBadge>
                      </td>
                      <td className="px-5 py-4">{delivery.trackingNumber ?? '-'}</td>
                      <td className="px-5 py-4">
                        {delivery.status === 'PREPARING' ? (
                          <form
                            className="flex min-w-[240px] gap-2"
                            onSubmit={(event) => {
                              event.preventDefault()
                              startDelivery(delivery)
                            }}
                          >
                            <input
                              required
                              value={trackingNumbers[delivery.deliveryId] ?? ''}
                              onChange={(event) =>
                                setTrackingNumbers((current) => ({
                                  ...current,
                                  [delivery.deliveryId]: event.target.value,
                                }))
                              }
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                              aria-label="운송장 번호"
                              inputMode="numeric"
                              placeholder="운송장 번호"
                            />
                            <button
                              type="submit"
                              disabled={isStarting}
                              className="whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:bg-slate-300"
                            >
                              {isStarting ? '처리 중' : '배송 시작'}
                            </button>
                          </form>
                        ) : (
                          <span className="whitespace-nowrap text-xs text-slate-400">{delivery.status === 'SHIPPED' ? '도착하면 자동 완료' : '-'}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {startDeliveryMutation.isError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          배송 시작에 실패했어요. 운송장 번호와 배송 상태를 확인해 주세요.
        </p>
      )}
    </section>
  )
}

function SellerRefundManagement() {
  const refundsQuery = useRefunds(true, 'REQUESTED')
  const approveMutation = useApproveRefunds()
  const rejectMutation = useRejectRefund()
  const [selectedRefundIds, setSelectedRefundIds] = useState<string[]>([])
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const refunds = refundsQuery.data?.content ?? []
  const allSelected = refunds.length > 0 && selectedRefundIds.length === refunds.length
  const mutationPending = approveMutation.isPending || rejectMutation.isPending

  function toggleRefund(refundId: string) {
    setSelectedRefundIds((current) =>
      current.includes(refundId) ? current.filter((id) => id !== refundId) : [...current, refundId],
    )
  }

  function rejectOne(refund: Refund) {
    const reason = rejectionReason.trim()
    if (!reason) return
    rejectMutation.mutate({ refundId: refund.refundId, rejectionReason: reason }, {
      onSuccess: () => {
        setSelectedRefundIds((current) => current.filter((id) => id !== refund.refundId))
        setRejectingId(null)
        setRejectionReason('')
        setMessage({ type: 'success', text: '환불 요청을 거절했어요. 구매자 주문 화면에 사유가 보여요.' })
      },
      onError: (error) => setMessage({ type: 'error', text: errorMessage(error, '거절하지 못했어요. 요청 상태를 확인해 주세요.') }),
    })
  }

  function approveSelected() {
    if (selectedRefundIds.length === 0) return
    approveMutation.mutate(selectedRefundIds, {
      onSuccess: () => {
        setSelectedRefundIds([])
        setMessage({ type: 'success', text: '선택한 환불 요청을 승인했어요.' })
      },
      onError: (error) => setMessage({ type: 'error', text: errorMessage(error, '승인하지 못했어요. 요청 상태를 확인해 주세요.') }),
    })
  }

  function approveOne(refundId: string) {
    approveMutation.mutate([refundId], {
      onSuccess: () => setMessage({ type: 'success', text: '환불 요청을 승인했어요.' }),
      onError: (error) => setMessage({ type: 'error', text: errorMessage(error, '승인하지 못했어요. 요청 상태를 확인해 주세요.') }),
    })
  }

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="font-bold">환불 요청 목록</h2>
          <p className="mt-1 text-sm text-slate-500">배송 완료 후 7일 안에 들어온 요청이에요. 거절하면 사유를 남겨야 해요.</p>
        </div>
        <button type="button" disabled={selectedRefundIds.length === 0 || mutationPending} onClick={approveSelected} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
          {approveMutation.isPending ? '승인하는 중' : `선택한 ${selectedRefundIds.length}건 승인`}
        </button>
      </div>
      {message && <p role={message.type === 'error' ? 'alert' : 'status'} className={`border-b border-slate-100 px-5 py-3 text-sm ${message.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{message.text}</p>}
      {refundsQuery.isPending && <div className="h-48 animate-pulse bg-slate-50" />}
      {refundsQuery.isError && <p className="px-5 py-12 text-center text-sm text-red-600">환불 요청 목록을 불러오지 못했어요.</p>}
      {!refundsQuery.isPending && !refundsQuery.isError && refunds.length === 0 && <p className="px-5 py-12 text-center text-sm text-slate-500">접수된 환불 요청이 없어요.</p>}
      {refunds.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="w-12 px-5 py-3"><input type="checkbox" checked={allSelected} onChange={() => setSelectedRefundIds(allSelected ? [] : refunds.map((refund) => refund.refundId))} disabled={mutationPending} aria-label="환불 요청 전체 선택" /></th>
                <th className="px-5 py-3">주문 상품</th>
                <th className="px-5 py-3">환불 금액</th>
                <th className="px-5 py-3">사유</th>
                <th className="px-5 py-3">요청일</th>
                <th className="px-5 py-3">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {refunds.map((refund) => (
                <tr key={refund.refundId}>
                  <td className="px-5 py-4"><input type="checkbox" checked={selectedRefundIds.includes(refund.refundId)} onChange={() => toggleRefund(refund.refundId)} disabled={mutationPending} aria-label={`${money(refund.refundAmount)} 환불 요청 선택`} /></td>
                  <td className="px-5 py-4 font-mono text-xs">{shortId(refund.orderItemId)}</td>
                  <td className="px-5 py-4 font-bold">{money(refund.refundAmount)}</td>
                  <td className="max-w-xs px-5 py-4 text-slate-600">{refund.reason}</td>
                  <td className="px-5 py-4 text-xs text-slate-500">{new Date(refund.requestedAt).toLocaleString('ko-KR')}</td>
                  <td className="px-5 py-4">
                    {rejectingId === refund.refundId ? (
                      <form className="flex min-w-[260px] flex-col gap-2" onSubmit={(event) => { event.preventDefault(); rejectOne(refund) }}>
                        <textarea required autoFocus maxLength={500} value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} aria-label="거절 사유" placeholder="거절 사유 (구매자에게 보여요)" className="min-h-16 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                        <div className="flex gap-2">
                          <button disabled={mutationPending || !rejectionReason.trim()} className="whitespace-nowrap rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">{rejectMutation.isPending ? '거절하는 중' : '거절하기'}</button>
                          <button type="button" onClick={() => { setRejectingId(null); setRejectionReason('') }} className="whitespace-nowrap rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600">취소</button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex gap-2">
                        <button type="button" disabled={mutationPending} onClick={() => approveOne(refund.refundId)} className="whitespace-nowrap rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">승인</button>
                        <button type="button" disabled={mutationPending} onClick={() => { setRejectingId(refund.refundId); setRejectionReason('') }} className="whitespace-nowrap rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-600 disabled:cursor-not-allowed disabled:opacity-40">거절</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function SellerDeliverySkeleton() {
  return (
    <div className="space-y-3 p-5" aria-label="배송 목록을 불러오는 중이에요.">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100" />
      ))}
    </div>
  )
}

function sellerStatusLabel(status: SellerStatus) {
  return status === 'PENDING' ? '승인 대기' : status === 'APPROVED' ? '승인 완료' : '반려'
}

function sellerStatusTone(status: SellerStatus) {
  return status === 'APPROVED' ? 'green' : status === 'REJECTED' ? 'red' : 'orange'
}

function formatApplicationDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ko-KR')
}

function AdminSellerApplications() {
  const [keyword, setKeyword] = useState('')
  const [submittedKeyword, setSubmittedKeyword] = useState('')
  const [page, setPage] = useState(0)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const applicationsQuery = useSellerApplications(submittedKeyword, page)
  const processMutation = useProcessSellerApplication()
  const applications = applicationsQuery.data?.content ?? []
  const pageInfo = applicationsQuery.data?.pageInfo

  const process = (application: SellerApplication, status: 'APPROVED' | 'REJECTED') => {
    if (status === 'REJECTED' && !rejectReason.trim()) return
    processMutation.mutate(
      {
        applicationId: application.id,
        input: {
          status,
          ...(status === 'REJECTED' ? { rejectReason: rejectReason.trim() } : {}),
        },
      },
      {
        onSuccess: () => {
          setRejectingId(null)
          setRejectReason('')
        },
      },
    )
  }

  return (
    <section className="mt-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-bold text-slate-950">판매자 신청 목록</h2>
            <p className="mt-1 text-sm text-slate-500">
              신청 정보를 확인하고 판매자 입점을 승인하거나 반려할 수 있어요.
            </p>
          </div>
          <form
            className="flex w-full gap-2 sm:w-auto"
            onSubmit={(event) => {
              event.preventDefault()
              setPage(0)
              setSubmittedKeyword(keyword.trim())
            }}
          >
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500 sm:w-56"
              placeholder="업체명, 담당자 검색"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-700"
            >
              검색
            </button>
          </form>
        </div>
      </div>

      {applicationsQuery.isPending && (
        <div className="mt-4 space-y-3">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="h-40 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      )}

      {applicationsQuery.isError && (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          판매자 신청 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
        </div>
      )}

      {!applicationsQuery.isPending && !applicationsQuery.isError && applications.length === 0 && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {submittedKeyword ? '검색 결과가 없어요.' : '판매자 신청이 없어요.'}
        </div>
      )}

      <div className="mt-4 space-y-3">
        {applications.map((application) => (
          <article key={application.id} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-slate-950">{application.companyName}</h3>
                  <StatusBadge tone={sellerStatusTone(application.status) as 'green' | 'orange' | 'red'}>
                    {sellerStatusLabel(application.status)}
                  </StatusBadge>
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  대표 {application.repName}, 사업자등록번호 {application.bizRegNo}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  신청자 {application.managerName}, {application.managerPhone}, {application.loginId}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {application.bizAddress}, 신청일 {formatApplicationDate(application.createdAt)}
                </p>
              </div>
              {application.status === 'PENDING' && (
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={processMutation.isPending}
                    onClick={() => process(application, 'APPROVED')}
                    className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    승인
                  </button>
                  <button
                    type="button"
                    disabled={processMutation.isPending}
                    onClick={() => {
                      setRejectingId(rejectingId === application.id ? null : application.id)
                      setRejectReason('')
                    }}
                    className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    반려
                  </button>
                </div>
              )}
            </div>
            {rejectingId === application.id && (
              <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row">
                <input
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-red-400"
                  placeholder="반려 사유를 입력해 주세요."
                />
                <button
                  type="button"
                  disabled={!rejectReason.trim() || processMutation.isPending}
                  onClick={() => process(application, 'REJECTED')}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  반려 확정
                </button>
              </div>
            )}
          </article>
        ))}
      </div>

      {pageInfo && pageInfo.totalPages > 1 && (
        <div className="mt-5 flex items-center justify-center gap-3 text-sm">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage((current) => current - 1)}
            className="rounded-lg border border-slate-200 px-3 py-2 font-semibold disabled:opacity-40"
          >
            이전
          </button>
          <span className="text-slate-500">
            {pageInfo.page + 1} / {pageInfo.totalPages}
          </span>
          <button
            type="button"
            disabled={pageInfo.last}
            onClick={() => setPage((current) => current + 1)}
            className="rounded-lg border border-slate-200 px-3 py-2 font-semibold disabled:opacity-40"
          >
            다음
          </button>
        </div>
      )}
    </section>
  )
}

function AdminAccessPage({ section = 'dashboard' }: { section?: string }) {
  const { isAuthenticated, role } = useAuthState()
  if (role === 'ADMIN') return <DashboardPage role="admin" section={section} />
  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-20 text-center sm:px-8">
        <Icon name="shield" className="mx-auto h-10 w-10 text-slate-400" />
        <h1 className="mt-5 text-3xl font-black">관리자만 볼 수 있어요</h1>
        <p className="mt-3 text-sm text-slate-500">
          {isAuthenticated ? '지금 계정에는 관리자 권한이 없어요.' : '관리자 계정으로 로그인해 주세요.'}
        </p>
        <Link to="/admin/login" className="mt-8 inline-block rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white">
          관리자 로그인
        </Link>
      </main>
    </PublicLayout>
  )
}

function NotFoundPage() {
  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-24 text-center sm:px-8">
        <p className="text-sm font-bold text-emerald-700">404</p>
        <h1 className="mt-3 text-3xl font-black">없는 페이지예요</h1>
        <p className="mt-3 text-sm text-slate-500">주소가 바뀌었거나 삭제된 페이지일 수 있어요.</p>
        <div className="mt-8 flex justify-center gap-3">
          <Link to="/" className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">홈으로</Link>
          <Link to="/time-deals" className="rounded-xl bg-slate-100 px-5 py-3 text-sm font-bold text-slate-700">타임딜 보기</Link>
        </div>
      </main>
    </PublicLayout>
  )
}

function App() {

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/products" element={<ProductsPage />} />
      <Route path="/time-deals" element={<ProductsPage timeDeals />} />
      <Route path="/products/:productId" element={<ProductDetailPage />} />
      <Route path="/time-deals/:productId" element={<ProductDetailPage timeDeal />} />
      <Route path="/checkout" element={<CheckoutPage />} />
      <Route path="/payment/success" element={<PaymentSuccessPage />} />
      <Route path="/payment/fail" element={<PaymentFailPage />} />
      <Route path="/payments/success" element={<PaymentSuccessPage />} />
      <Route path="/payments/fail" element={<PaymentFailPage />} />
      <Route path="/orders" element={<OrdersPage />} />
      <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      <Route path="/me" element={<MyPage />} />
      <Route path="/login" element={<AuthPage />} />
      <Route path="/signup" element={<AuthPage />} />
      <Route path="/admin/login" element={<AuthPage />} />
      <Route path="/seller/login" element={<SellerLoginPage />} />
      <Route path="/seller/apply" element={<SellerApplyPage />} />
      <Route path="/seller/reapply" element={<SellerReapplyPage />} />
      <Route path="/seller" element={<SellerAccessPage />} />
      <Route path="/seller/products" element={<SellerAccessPage section="products" />} />
      <Route path="/seller/stocks" element={<SellerAccessPage section="stocks" />} />
      <Route path="/seller/time-deals" element={<SellerAccessPage section="time-deals" />} />
      <Route path="/seller/time-deals/stocks" element={<SellerAccessPage section="time-deal-stocks" />} />
      <Route path="/seller/orders" element={<SellerAccessPage section="orders" />} />
      <Route path="/seller/refunds" element={<SellerAccessPage section="refunds" />} />
      <Route
        path="/seller/settlements"
        element={<SellerAccessPage section="settlements" />}
      />
      <Route path="/admin" element={<AdminAccessPage />} />
      <Route path="/admin/sellers" element={<AdminAccessPage section="sellers" />} />
      <Route
        path="/admin/products"
        element={<AdminAccessPage section="admin-products" />}
      />
      <Route path="/admin/orders" element={<AdminAccessPage section="admin-orders" />} />
      <Route path="/admin/stocks" element={<AdminAccessPage section="admin-stocks" />} />
      <Route
        path="/admin/settlements"
        element={<AdminAccessPage section="settlements" />}
      />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default App
