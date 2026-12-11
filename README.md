<div align="center">

# 파릇 프론트 데모

*산지 신선식품을 정해진 시간과 수량만큼 할인해서 파는 타임딜 서비스, 파릇의 웹 화면*

[서비스 열기](https://parut.vercel.app) &nbsp;|&nbsp; [시연 영상](docs/demo/parut-demo.mp4) &nbsp;|&nbsp; [설계 문서](docs/DETAILS.md) &nbsp;|&nbsp; [백엔드](https://github.com/ssongcookie/parut)

<sub><a href="#개요">개요</a> &nbsp;&nbsp; <a href="#기술-선택">기술 선택</a> &nbsp;&nbsp; <a href="#주요-기능">주요 기능</a> &nbsp;&nbsp; <a href="#실행">실행</a></sub>

<br>

![React](https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=black) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) ![TanStack Query](https://img.shields.io/badge/TanStack_Query_5-FF4154?style=flat-square&logo=reactquery&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)

<br>

<img src="docs/demo/parut-demo.gif" alt="파릇 시연 하이라이트" width="720">

</div>

## 개요

- 인원과 역할: 팀 프론트엔드를 옮겨 와 데모 모드와 화면 개선을 더한 개인 저장소
- 스택: React 19, TypeScript, Vite, React Router 7, TanStack Query 5, axios, Tailwind CSS 4, oxlint, vitest
- 데모 모드: 백엔드 없이 브라우저 안의 가짜 API가 백엔드와 같은 규칙으로 응답, 데이터는 예시, 결제는 실제로 청구되지 않음

## 기술 선택

- **TanStack Query**: 서버 데이터는 TanStack Query로, 화면 안 일시 상태는 React state로 나눠 같은 서버 데이터를 여러 저장소에 중복 저장하지 않음. 데이터 변경은 mutation 후 관련 query 무효화로 처리 (팀 결정)

**그 밖의 스택**

- **Vite**: vite.config.ts에 React와 Tailwind 플러그인만 두고 VITE_DEMO, VITE_API_BASE_URL 환경변수로 데모와 실제 백엔드를 전환. 값이 빌드 때 고정돼 전환하려면 다시 빌드해야 하는 점 감수 (팀 결정)
- **React Router 7**: 구매자, 판매자, 관리자 경로를 나눠 데모 바에서 역할별로 이동. SPA라 vercel.json에 index.html 리라이트를 둔 점 감수 (팀 결정)
- **axios 어댑터(데모 모드)**: lib/api.ts의 axios 클라이언트는 그대로 두고 adapter만 demo/adapter.ts로 바꿔 화면 코드 수정 없이 가짜 API가 응답. 가짜 API가 백엔드 규칙을 따라가게 손으로 맞추는 점 감수
- **TypeScript**: build 스크립트가 vite build 전에 tsc -b를 돌려 타입 오류가 있으면 배포 빌드가 멈춤. 백엔드 응답 타입은 자동 생성 없이 직접 적어 API가 바뀌면 함께 고치는 점 감수 (팀 결정)
- **Tailwind CSS 4**: @tailwindcss/vite 플러그인으로 설정 파일 없이 적용하고 index.css에는 한글 줄바꿈, 모바일 표 스타일만 둠. 4,600줄이 넘는 App.tsx 안에서 클래스 문자열이 길어지는 점 감수 (팀 결정)
- **oxlint, vitest**: Vite 설정을 그대로 쓰는 vitest로 주문, 환불 api.test.ts를 돌리고 oxlint로 정적 검사. 테스트가 API 두 영역뿐이라 화면 흐름은 직접 눌러 확인하는 점 감수 (팀 결정)

## 주요 기능

- 화면 맨 위 데모 바에서 구매자, 판매자, 관리자로 바로 전환
- 구매자: 타임딜 주문, 결제, 배송 현황, 구매확정, 환불 요청, 오픈 알림
- 판매자: 상품과 타임딜 등록, 재고, 배송 시작, 환불 승인과 거절, 정산 내역
- 관리자: 할 일 요약, 판매자 승인, 정산 일괄 승인, 배송과 환불 조회

## 백엔드와 맞춘 규칙

- 주문 취소는 결제 전이나 상품 준비 중일 때만 가능
- 환불 요청은 배송 완료 뒤 7일 안에만 가능, 판매자가 거절하면 사유를 남기고 구매자 주문 화면에 그대로 표시
- 구매확정은 배송 완료 뒤에만 가능하고, 이때 정산 대기 건 생성
- 타임딜은 오픈 전에만 수정, 삭제 가능하고 진행 중에는 중지만 가능

## 실행

```bash
npm install
npm run dev        # 데모 모드로 실행 (백엔드 필요 없음)
```

## 더 보기

- [설계 문서 전체](docs/DETAILS.md)
