# 파릇 프론트엔드

산지 신선식품을 정해진 시간과 수량만큼 할인해서 파는 타임딜 서비스, 파릇의 웹 화면입니다.

- 데모: https://parut.vercel.app
- 전체 시연 영상(49초): [docs/demo/parut-demo.mp4](./docs/demo/parut-demo.mp4)

[![파릇 시연 하이라이트](./docs/demo/parut-demo.gif)](./docs/demo/parut-demo.mp4)

주문과 결제, 판매자 배송 시작, 관리자 정산 승인 장면입니다. 누르면 전체 영상이 열립니다.

## 데모 모드

배포한 데모는 백엔드 없이 동작합니다. 브라우저 안의 가짜 API가 백엔드와 같은 규칙으로 응답하고, 데이터는 예시입니다. 결제는 실제로 청구되지 않습니다.

- 화면 맨 위 데모 바에서 구매자, 판매자, 관리자로 바로 바꿔 볼 수 있습니다.
- 주문, 재고, 정산은 브라우저(localStorage)에 저장됩니다. 데모 바의 "처음 상태로"를 누르면 예시 데이터로 돌아갑니다.
- 판매자가 배송을 시작하면 20초 뒤 자동으로 배송 완료가 됩니다. 실제 서비스에서는 백엔드 스케줄러가 처리합니다.

| 역할 | 둘러볼 흐름 |
| --- | --- |
| 구매자 | 타임딜 주문, 결제, 배송 현황, 구매확정, 환불 요청, 오픈 알림 |
| 판매자 | 상품과 타임딜 등록, 재고, 배송 시작, 환불 승인과 거절, 정산 내역 |
| 관리자 | 할 일 요약, 판매자 승인, 정산 일괄 승인, 배송과 환불 조회 |

## 백엔드 규칙 반영

화면은 백엔드 코드의 규칙에 맞춰 두었습니다.

- 배송비는 판매자(배송 묶음)마다 3,000원입니다.
- 주문 취소는 결제 전이나 상품 준비 중일 때만 됩니다.
- 환불 요청은 배송 완료 뒤 7일 안에만 됩니다. 판매자가 거절하면 사유를 남겨야 하고, 구매자 주문 화면에 그대로 보입니다.
- 구매확정은 배송 완료 뒤에만 되고, 이때 정산 대기 건이 생깁니다.
- 타임딜은 오픈 전에만 수정, 삭제할 수 있고, 진행 중에는 중지만 됩니다.
- 장바구니 API가 없어서 상품 상세에서 바로 주문합니다.

## 실행

```bash
npm install
npm run dev        # 데모 모드로 실행 (백엔드 필요 없음)
```

실제 백엔드에 붙이려면 `.env`를 만들고 데모 모드를 끕니다.

```bash
cp .env.example .env
```

```dotenv
VITE_DEMO=false
VITE_API_BASE_URL=http://localhost:8080
```

| 명령 | 하는 일 |
| --- | --- |
| `npm run dev` | 개발 서버 |
| `npm run build` | 타입 검사와 프로덕션 빌드 |
| `npm run lint` | 정적 검사 (oxlint) |
| `npm run test` | 단위 테스트 (vitest) |
| `npm run preview` | 빌드 결과 미리보기 |

## 배포

Vercel에 연결되어 있고, `main` 브랜치에 푸시하면 https://parut.vercel.app 에 자동으로 배포됩니다. 주소로 바로 들어와도 열리도록 `vercel.json`에서 모든 경로를 `index.html`로 보냅니다.

## 구조

```text
src/
  App.tsx            화면과 라우팅
  index.css          Tailwind, 한글 줄바꿈, 모바일 표 스타일
  lib/api.ts         axios 클라이언트 (데모 모드면 가짜 API로 연결)
  features/*         도메인별 API 함수와 TanStack Query 훅
  demo/              데모 모드 가짜 API
    seed.ts          예시 데이터 (계정, 상품, 타임딜, 주문)
    handlers/*       엔드포인트별 응답 (계정, 상품, 주문)
    domain.ts        상태 전이, 재고, 정산 규칙
```

## 스택

React 19, TypeScript, Vite, React Router 7, TanStack Query 5, axios, Tailwind CSS 4, oxlint, vitest

## 문서

- [개발 가이드](./codex.md)
- [문서 목록](./docs/README.md)

## 저장소

팀 프로젝트 [52saseyo/parut_frontend](https://github.com/52saseyo/parut_frontend)를 옮겨 와서 데모 모드와 화면 개선을 더한 개인 저장소입니다. 백엔드는 [52saseyo/parut](https://github.com/52saseyo/parut)입니다.
