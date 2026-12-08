// VITE_DEMO=false 로 빌드할 때만 실제 백엔드를 호출한다. 기본값은 데모 모드.
export const isDemo: boolean = import.meta.env.VITE_DEMO !== 'false'

export const DEMO_STORAGE_KEY = 'parut.demo.v1'
export const DEMO_BASE_URL = 'https://demo.parut.local'
export const DEMO_UPLOAD_ORIGIN = 'https://demo-upload.parut.local'

/** 판매자가 발송 처리한 뒤 배송 완료로 바뀌기까지 걸리는 시간 (백엔드 스케줄러 흉내) */
export const AUTO_DELIVER_AFTER_MS = 20_000
