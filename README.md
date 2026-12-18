# 2team_basic_project — TeamTalk (사내 협업 메신저)

KDT 풀스택 4회차 기본 프로젝트 2팀 · 주제: **실시간 채팅 웹 애플리케이션** (회사에서 쓰는 채팅)

팀원 시안(TeamTalk·화면 시안·WorkFlow Talk)과 필수 기능 베이스를 합친 **초안**이에요. 이 위에서 각자 기능을 맡아 보완해요.
- **메인 페이지 = 메신저** (`/`): 왼쪽 메뉴 · 가운데 대화/오늘/업무 · 오른쪽 정보·📁 드라이브 패널
- **드라이브·편집기 페이지** (`/drive`): 폴더 관리·편집기, 채팅은 오른쪽 아래 💬 팝업
- 화면마다 **실제**(서버와 연결) / **시연**(예시 데이터, 새로고침하면 처음으로) 표시가 있어요

> 원래 팀 저장소 README(과제 목표)는 맨 아래 [과제 목표](#과제-목표-팀-readme-원본)에 그대로 두었어요.

## 진행 상황

| 단계 | 내용 | 상태 |
|---|---|---|
| 1 | 폴더 구조, 서버·화면 뼈대, DB 테이블 | ✅ |
| 2 | 회원가입·로그인 (JWT) | ✅ |
| 3 | 채팅방 만들기·목록·입장 | ✅ |
| 4 | 실시간 메시지 + 저장·이전 대화 | ✅ |
| 5 | 읽음 숫자 + 안 읽은 개수 알림 | ✅ |
| 6 | 반응형 화면 | ✅ |
| 7 | 읽음 확인(누가 읽었는지), 메시지 수정·삭제, 반응(이모지), 프로필 동그라미 | ✅ |
| 8 | 내 프로필: 사진 올리기·지우기, 이름·부서 수정 (바꾸면 모두의 화면에 바로 반영) | ✅ |
| 9 | 공유 드라이브 기본: 폴더 트리, 파일 올리기(여러 개·끌어다 놓기)·내려받기·이름 바꾸기·옮기기, 휴지통, 활동 기록 / 부서 목록 | ✅ |
| 10 | 드라이브 권한: 폴더별 보기·편집·관리 (사람·부서·전체), 위 폴더에서 상속·끊기(🔒), 관리자 / 내려받기 서명 주소 | ✅ |
| 11 | 채팅 연결: 📎 파일 카드 메시지(드라이브에서 고르기·컴퓨터에서 올려서 공유, **여는 사람 권한**으로 🔒), 파일 알림(그 폴더를 볼 수 있는 사람에게만) | ✅ |
| 12 | AI 봇: 🤖 봇 1:1 방·단체방 `@봇`, 드라이브 문서에서 찾아 Claude 가 답 + 출처 카드, **볼 수 있는 문서만**(봇 허용 폴더), 키 없으면 찾은 문서만 | ✅ |
| 13 | **메인 메신저 초안**: TeamTalk식 3단 화면, 📁 물풍선 드라이브 패널(파일·폴더 끌어다 공유, 폴더 카드), 입력칸 `/` 명령 → 업무 카드(휴가·회의실·주간보고·공지), 업무 메뉴 6개(공지·결재/휴가·회의실·캘린더·주간보고·요청, 시연 데이터) — `client/src/workspace/` | 초안 |
| 14 | **Cloudflare 전환**: Workers(Hono) + Durable Object WebSocket + D1 + R2, 무료 요금제(CPU 10ms)에 맞춰 무거운 일은 브라우저로 | ✅ |
| 🧪 | 편집기 시험판 A (이 초안에 포함, `/drive` 페이지): VS Code 같은 화면(왼쪽 폴더·파일 탐색기, 가운데 탭·좌우/위아래 최대 6칸 나누기), 글·사진·PDF·엑셀 편집, 워드·PPT·svg 보기 — `client/src/editors/README.md` | 시험 중 |

## 화면

**메인 화면은 메신저**(`/`), **드라이브·편집기는 다른 페이지**(`/drive`)예요. 위쪽 메뉴의 "메신저" / "📁 드라이브 · 편집기"로 오가요.

### 메인 (메신저) — `client/src/workspace/`

| 위치 | 내용 | 상태 |
|---|---|---|
| 왼쪽 | 🏠 오늘 · 🤖 AI 봇 · 📁 드라이브 · 업무 메뉴 · 채널(만들기·참여·안 읽은 수) · 부서방(자동 참여, 다른 부서는 🔒 이름만) · 1:1 대화 · 내 상태 | 채널·부서방·봇·1:1 실제, 검색·상태는 화면만 |
| 가운데 "오늘" (`/`) | 안 읽은 메시지·결재 대기·공지·오늘 일정 요약 | 안 읽은 메시지 실제, 나머지 시연 |
| 가운데 대화 (`/rooms/:id`) | 실시간 채팅 (아래 메시지 설명과 같음) | 실제 |
| 오른쪽 패널 | ℹ️ 정보(참여자·공유된 자료) / 📁 드라이브. 패널을 닫으면 대화 오른쪽 아래에 📁 **물풍선** → 누르면 패널이 옆에 붙어 열려 메시지를 가리지 않음 | 실제 |
| 드라이브 패널 | 파일·폴더를 **대화창으로 끌어다 놓으면 카드**로 공유 (휴대폰은 "공유" 버튼). 폴더 카드도 파일 카드처럼 **여는 사람 권한**으로 확인 | 실제 |
| 입력칸 `/` | `/휴가` `/회의실` `/주간보고` `/공지` → 입력창 → **업무 카드 메시지**, `/봇` → `@봇 ` | 카드는 실제 메시지 |
| 업무 메뉴 (`/w/:메뉴`) | **공지(실제 저장: 전체·부서 공지, 필독·고정·첨부·읽음 확인·다시 알리기)** · 결재/휴가(결재선·승인/반려, 남은 연차) · 회의실 예약(시간표) · 캘린더(월) · 주간보고(제출 현황) · 요청(공문 수신·발신) | 시연. "채팅방에 알리기"를 고르면 진짜 카드 |

`/회의실`로 예약하면 회의실 시간표·캘린더·오늘 일정에, `/휴가`로 신청하면 결재함·캘린더에 같이 보여요 (시연 데이터, `workspace/demoData.js`).

### 드라이브 · 편집기 페이지 / 채팅 팝업


| | 넓은 화면 (768px 이상) | 좁은 화면 (모바일) |
|---|---|---|
| 드라이브 (`/drive`, 첫 화면) | 왼쪽 폴더 트리 + 가운데 파일 목록 | 파일 목록만 (위쪽 경로 › 로 이동) |
| 채팅 팝업 | 오른쪽 아래 380px 창: 방 목록 ↔ 대화 (← 로 목록, — 로 내리기) | 화면 전체로 열림 |

- 채팅 팝업은 페이지를 옮겨도 유지되고, 새로고침해도 열림 상태·보던 방을 기억해요 (브라우저 저장)
- 💬 버튼의 빨간 배지 = 안 읽은 메시지 수, 방 목록의 배지 = 방별 안 읽은 수
- 메시지: 내 글은 오른쪽(파란색), 남의 글은 왼쪽(이름·부서), 입장·퇴장 안내는 가운데
- 메시지 옆 노란 숫자 = 아직 안 읽은 사람 수
- 팝업에 떠 있지 않은 방에 새 메시지가 오면 💬 버튼 위에 알림 (누르면 팝업이 그 방으로 열림)
- 노란 숫자를 누르면 **읽은 사람** 창 (프로필 + 이름·부서)
- **드라이브** (`/drive`): 왼쪽 폴더 트리, 가운데 파일 목록. 파일 이름을 누르면 내려받기, 행을 우클릭(또는 ⋯)하면 내려받기·이름 바꾸기·옮기기·휴지통으로. 파일을 끌어다 놓으면 그 폴더에 올라감 (한 번에 20개, 하나 50MB까지, 실행 파일 금지). 휴지통에서 복원·영구 삭제. **폴더 권한(10단계)**: 내가 볼 수 있는 폴더만 보이고, 등급(보기·편집·관리)에 따라 버튼·메뉴가 달라짐. 관리 권한이 있으면 🔐 권한 설정 창에서 사람·부서·전체에게 등급을 주고, "위 폴더 권한 이어받기"를 끄면 🔒 (그 목록에 있는 사람만). 맨 위 폴더는 관리자만 만듦
- 부서는 목록에서 고름 (회원가입·프로필). 10단계 폴더 권한의 기준
- 상단 오른쪽 내 이름을 누르면 **내 프로필** (`/profile`): 사진 올리기·지우기, 이름·부서 수정. 사진은 화면에서 가운데를 정사각형으로 잘라 256px JPEG로 줄여 올림
- 프로필: 사진이 없으면 이름 첫 글자 + 사람마다 정해진 색 (`components/users/Avatar.jsx`). 같은 사람이 5분 안에 이어 보낸 글은 프로필·이름을 한 번만
- 메시지 메뉴: **PC는 말풍선 우클릭**(그 자리에 뜸), **휴대폰은 탭**(말풍선 아래에 뜸). 반응 6개(👍 ❤️ 😂 😮 😢 🙏) · 읽음 확인 · 복사 · (내 글만) 수정 · 삭제. 다른 곳을 누르거나 Esc·스크롤하면 닫힘. 마우스 왼쪽 클릭은 글자 선택용
- 반응 칩을 누르면 같은 반응 추가/취소
- 움직임: 새 메시지·메뉴·반응·읽은 사람 창·알림이 슬라이드로 나타남, 참여자 목록(👥)은 열고 닫을 때 높이가 부드럽게 바뀜, 채팅 팝업은 아래에서 떠오르고 방 ↔ 목록은 옆으로 밀려 들어옴. 시스템의 "동작 줄이기"를 켜면 효과 없음
- 수정한 글은 "(수정됨)", 지운 글은 "삭제된 메시지예요."로 자리가 남아요

## 기술

**배포까지 Cloudflare 하나로** (2026-12-03 팀 결정). 화면·API·실시간을 Worker 하나가 맡아요.

| 영역 | 기술 |
|---|---|
| 화면 | React 19 (Vite), React Router — 빌드한 정적 파일을 Worker 가 같이 내려줌 |
| 서버 | **Cloudflare Workers** + Hono 4 (Express 와 비슷한 라우터) — `worker/` |
| 실시간 | **순수 WebSocket** + **Durable Object** (Hibernation) → [아래 설명](#백엔드-및-통신-rest-api--websocket) |
| DB | **D1** (SQLite) — 봇 검색은 FTS5 trigram |
| 파일 | **R2** (드라이브 파일·프로필 사진) |
| 로그인 | JWT (jose) + PBKDF2 (Web Crypto). 토큰은 브라우저 localStorage |
| 요금제 | Workers **무료** — 요청 하나에 CPU 10ms. 그래서 PDF·엑셀 글 뽑기, 구글 iCal 해석은 **브라우저**가 해요 |

> 예전 Express + Socket.IO + MySQL 판은 `server/`·`db/` 에 남아 있어요 (참고용, 화면은 더 이상 붙지 않음).

## 백엔드 및 통신 (REST API + WebSocket)

과제 목표 3번 "백엔드 및 통신"을 이렇게 구현했어요. Worker 하나가 **REST API**를, Durable Object 가 **WebSocket 서버**를 맡아요.

| 과제 항목 | 구현 | 위치 |
|---|---|---|
| REST API 구축 | Hono (Workers). 로그인·회원가입, 채팅방, 지난 메시지, 사용자·프로필, 부서, 공유 드라이브, 캘린더, 구글 연동, AI 봇 | `worker/src/modules/<기능>/*.routes.js` · [REST API 문서](docs/REST-API.md) |
| **WebSocket 서버 구현** | Durable Object `Realtime` 이 WebSocket 연결을 직접 받음 (라이브러리 없이). 로그인 확인, 방 단위로 보내기, 응답 확인(ack), 실시간 메시지·읽음·알림·반응·수정·삭제·드라이브·캘린더 변경 알림 | `worker/src/realtime/` · [소켓 이벤트 문서](docs/소켓-이벤트.md) |
| 데이터베이스 연동 및 메시지 저장 | D1 (SQLite). 소켓으로 받은 메시지를 **DB 에 먼저 저장한 뒤** 방 사람들에게 보냄 | `worker/src/lib/db.js` · `worker/migrations/` |

### 무엇을 REST 로, 무엇을 WebSocket 으로?

| | REST API (HTTP) | WebSocket |
|---|---|---|
| 방식 | 화면이 물어보면 서버가 한 번 답함 | 연결을 계속 열어 두고 **서버가 먼저** 보낼 수 있음 |
| 맡는 일 | 로그인, 방 목록·만들기, **지난 메시지 불러오기**, 파일 올리기·내려받기, 프로필, 캘린더 | **새 메시지 보내기·받기**, 읽음 숫자, 새 메시지 알림, 반응, 수정·삭제, 드라이브·캘린더 변경 알림 |
| 예 | `GET /api/rooms/3/messages` | 보내기 `message:send` → 서버가 저장 → 방 사람 모두에게 `message:new` |

### WebSocket 서버 (Durable Object)

- **Durable Object** = Cloudflare 가 "이 이름의 객체는 세상에 하나"를 보장해 주는 작은 서버. 모든 WebSocket 연결을 `Realtime` 객체 하나가 받아서, 누가 어느 방을 보고 있는지 알고 그 사람들에게만 보내요
- **Hibernation**: 오가는 글이 없으면 객체가 잠들어도 연결은 유지돼요 (요금·자원 절약). 소켓마다 "누구인지·보는 방"을 붙여 둬서 깨어나도 그대로
- 연결 순서

```text
① GET /ws  (Upgrade: websocket)          ← 101 Switching Protocols   (처음부터 WebSocket, 폴링 없음)
② 화면 → {"t":"auth","token":"…"}       서버가 로그인 표 확인
③ 서버 → {"t":"hello"}                   이후 이벤트는 {"t":"emit"…} / {"t":"event"…} / {"t":"ack"…}
```

- 확인하는 법: 개발자 도구 → **Network → WS** → `/ws` (101) → **Messages** 에서 `message:send`, `message:new` 가 오가는 것을 볼 수 있어요
- 화면 쪽 `client/src/lib/socket.js` 가 Socket.IO 와 같은 모양(`on`·`emit`·ack·자동 재연결)으로 감싸서, 컴포넌트 코드는 Socket.IO 때와 같아요

### 메시지 하나가 가는 길

```text
[보내는 화면] --(WebSocket) message:send--> [Durable Object] 로그인·방 참여 확인 → D1 messages 에 저장
                                              ├─(WebSocket) message:new ──────> 그 방을 보고 있는 화면들
                                              └─(WebSocket) notify:message ───> 방 참여자 (안 읽은 수 +1, 알림)
[다른 화면] 방을 보고 읽으면 --(WebSocket) message:read--> 책갈피 저장 → read:update 로 읽음 숫자 갱신
[새로고침·재연결] --(REST) GET /api/rooms/:id/messages--> D1 에서 지난 메시지 불러오기
[REST 로 바뀐 것] (방 참여·드라이브·캘린더) Worker → Durable Object RPC broadcast() → 해당 화면들
```

## 폴더 구조

```text
client/                 React 화면 (개발: localhost:5173 → Vite 가 /api·/ws 를 Worker 로 넘김)
  src/pages/            화면 단위 (드라이브, 로그인, 가입, 프로필, 상태)
  src/workspace/        메인 메신저 화면, 업무 메뉴
  src/chat/             채팅 (방 목록 RoomList, 대화 ChatRoom, 팝업)
  src/components/       드라이브 부품, 공용 부품, 메시지 목록·입력
  src/editors/          편집기 시험판 A
  src/calendar/ src/google/   캘린더, 구글 연동 (iCal 해석 icalFeed.js 는 브라우저에서)
  src/bot/              봇이 읽을 글 뽑기 (extractText.js) · 보내기 (botIndex.js)
  src/lib/api.js        REST API 호출 도우미
  src/lib/socket.js     실시간 연결 (순수 WebSocket, Socket.IO 같은 모양)
  src/auth/ src/notifications/   로그인 상태, 안 읽은 개수·알림
worker/                 서버 (Cloudflare Worker, 개발: localhost:8787)
  wrangler.jsonc        Worker 설정: D1·R2·Durable Object 연결, 화면 정적 파일
  migrations/           회사 DB 테이블·기본 데이터 (번호 순서대로, 회사 객체가 깰 때 자동으로 들어감 — src/tenant/migrations.js 에 한 줄)
  src/index.js          입구: 요청을 회사 객체로 보냄 (회사 코드), 회사 만들기
  src/app.js            회사 하나의 API: /api/* 라우터, /uploads 사진 (회사 객체 안에서 돎)
  src/tenant/           멀티 테넌시: 회사 DB 어댑터 · 마이그레이션 목록 · 회사 목록(D1) · R2 회사 폴더
  src/modules/<기능>/   기능별 API (auth, users, rooms, messages, drive, calendar, google, bot …)
  src/realtime/         회사 객체 = Durable Object (Realtime.js: 그 회사 DB + API + 실시간), 소켓 이벤트 처리 (chat.handlers.js), 알림 보내기 (io.js)
  src/lib/db.js         DB 도우미 (pool.query 모양, batch) — 지금 회사의 DB 로 감
  src/env.js            바인딩·설정 값 (요청마다)
  scripts/seed-users.mjs  시험 계정
docs/                   API·소켓 이벤트 약속 문서 → [REST API](docs/REST-API.md), [소켓 이벤트](docs/소켓-이벤트.md)
server/ db/             (예전) Express + Socket.IO + MySQL 판 — 참고용
```

## 실행 방법

### 1) 준비물
- Node.js 20 이상 (MySQL 은 필요 없어요 — D1·R2·Durable Object 를 `wrangler dev` 가 내 컴퓨터에서 흉내 내요)

### 2) 서버 (Worker)
```bash
cd worker
npm install
cp .dev.vars.example .dev.vars      # Windows: copy .dev.vars.example .dev.vars
# .dev.vars 의 JWT_SECRET 을 아무 긴 문자열(16자 이상)로 바꾼다
# (선택) AI 봇 답을 켜려면 ANTHROPIC_API_KEY (없으면 봇이 찾은 문서만 보여 줌). 이 파일은 GitHub 에 올리지 않음
# (npm run db:migrate 는 이제 필요 없음 — 회사 DB 는 서버가 알아서 만듦. 예전 로컬 데이터는 처음 켤 때 회사 techup 으로 옮겨짐)
npx wrangler login                  # (AI 봇까지 쓰려면, 처음 한 번) 브라우저로 Cloudflare 로그인
npm run dev                         # http://localhost:8787/api/health  — AI 봇(Gemma)까지 (로그인 필요)
# 또는
npm run dev:local                   # 로그인 없이 — AI 봇만 꺼짐 (봇은 찾은 문서만 보여 줌), 나머지는 똑같이
npm run seed:users                  # (새 터미널, 서버가 켜진 채로) 테스트 계정 4개 — 회사 techup (다른 회사: COMPANY=acme npm run seed:users)
```

로그인 화면에서 **회사 코드**를 먼저 넣어요. 처음 회사는 `techup` (멀티 테넌시 전 데이터가 여기로 옮겨짐). 새 회사는 로그인 화면의 **새 회사 만들기**.

| 테스트 계정 | 비밀번호 | 이름 · 부서 | 드라이브에서 |
|---|---|---|---|
| `test1` | `test1234` | 김테스트 · 개발팀 | 개발팀 폴더 **관리** (팀장 역할), 공통 보기 |
| `test2` | `test1234` | 이테스트 · 디자인팀 | 디자인팀 편집, 공통 보기 |
| `test3` | `test1234` | 박테스트 · 인사팀 | 인사팀 🔒 편집 (다른 팀은 못 봄), 공통 보기 |
| `admin` | `test1234` | 관리자 · 경영지원팀 | **모든 폴더 관리**, 맨 위 폴더 만들기 |

(개발용 계정이에요. 실제 서비스에서는 쓰지 않아요.)

### 3) 화면 (새 터미널)
```bash
cd client
npm install
npm run dev               # http://localhost:5173
```

첫 화면에 **서버 ✅ / DB ✅**가 보이고, 로그인하면 **소켓 ✅ 연결**까지 보이면 준비 끝이에요.
로컬 데이터는 `worker/.wrangler/state/` 에 있어요 (지우면 처음부터, GitHub 에 안 올라감).

### 4) 배포 (Cloudflare)
팀 Cloudflare 계정에서 한 번:
```bash
cd worker
npx wrangler login
npx wrangler d1 create teamtalk          # 나온 database_id 를 wrangler.jsonc 에 넣기
npx wrangler r2 bucket create teamtalk-files
npx wrangler secret put JWT_SECRET       # (선택) ANTHROPIC_API_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
npm run deploy                           # 화면 빌드 + Worker 올리기 → https://teamtalk.<계정>.workers.dev
```

## 추가 기능 붙이는 법

| 어디 | 어떻게 |
|---|---|
| 서버 API | `worker/src/modules/<기능>/` 폴더를 만들고 `worker/src/app.js`에 `app.route('/api/<기능>', …)` 한 줄 추가 |
| 화면 | `client/src/features/<기능>/` 에 컴포넌트, 필요하면 `App.jsx`에 Route 추가 |
| 새 메시지 종류 | `MessageItem.jsx`의 `RENDERERS` 표에 `type: 컴포넌트` 한 줄 추가 (예: `bot: BotMessage`) |
| DB | `worker/migrations/` 에 다음 번호 파일로 추가하고 **`worker/src/tenant/migrations.js` 에 한 줄** (빠뜨리면 `npm test` 가 알려 줌). 서버를 다시 켜거나 배포하면 회사 DB 마다 자동으로 들어감 (`db:migrate` 필요 없음). 기존 테이블의 **확장 칸**을 활용 |

**확장 칸** (처음부터 넣어 둔 칸)

| 칸 | 지금 | 이렇게 쓸 수 있어요 |
|---|---|---|
| `users.role` | `user` | `admin`(관리자), `bot`(챗봇 계정) |
| `users.department` | 부서 | 부서별 방, 조직도 |
| `rooms.type` | `group`, `bot`, `direct`(1:1), `department`(부서방) | `notice`(공지방) — 새 종류는 `rooms.access.js`에 볼 수 있는 조건을 넣어야 보임 |
| `messages.type` + `metadata` | `text` | `vacation`(휴가 신청 카드), `report`(주간보고), `reservation`(회의실 예약) — 추가 데이터는 `metadata` JSON에 |

## 자주 나는 오류

| 증상 | 확인할 것 |
|---|---|
| 서버 ❌ `JWT_SECRET(16자 이상)이 없어요` (500) | `worker/.dev.vars`에 `JWT_SECRET`이 있는지 (배포는 `wrangler secret put JWT_SECRET`) |
| DB ❌ `no such table` | `cd worker && npm run db:migrate` |
| 로그인할 때 `로그인 시도가 너무 많아요` (429) | 15분 안에 같은 아이디로 10번(같은 곳 전체 50번) 틀림 → 기다리거나, 개발 중이면 `npm run dev`를 다시 켜면 초기화 |
| `npm run dev` 가 `Failed to start the remote proxy session` · `CLOUDFLARE_API_TOKEN` 으로 멈춤 | AI 봇(Workers AI)은 로컬에서도 실제 Cloudflare 로 가서 **로그인이 필요**해요. `npx wrangler login` 하고 다시 `npm run dev`, 또는 AI 없이 `npm run dev:local` |
| 서버 ❌ `요청 실패 (500/502/504)` | Worker(`worker`에서 `npm run dev`)가 켜져 있는지, 포트 8787 |
| 소켓이 계속 "연결 중…" | Worker 가 켜져 있는지, 화면을 5173으로 열었는지 |
| 소켓 ❌ `unauthorized` | 로그인 토큰이 없거나 만료 → 로그아웃 후 다시 로그인 |
| 서버를 다시 켜면 모두 로그아웃됨 | `.dev.vars`의 `JWT_SECRET`이 바뀜 → 값을 고정 |
| 봇이 문서를 못 찾음 | 봇 허용 폴더인지, 그 파일을 **편집 권한 있는 사람**이 드라이브를 한 번 열었는지 (글 뽑기는 브라우저가 함) |

## 과제 목표 (팀 README 원본)

## 2팀의 프로젝트입니다

### 실시간 채팅 웹 애플리케이션 개발
1. 기능 설계 및 구현
 - 사용자 인증 및 채팅룸 생성
 - 실시간 메시지 전송 기능 구현
 - 읽음 표시 및 알림 기능 구현

2. 프론트엔드 개발
 - React 기반 UI 컴포넌트 설계
 - 반응형 디자인 및 상태 관리 구현
 - 실시간 업데이트 및 인터렉션 최적화

3. 백엔드 및 통신
 - Node.js Rest API구축
 - WebSocket 서버 구현
 - 데이터베이스 연동 및 메시지 저장

 #### 프로젝트에 필요한 부분이 있다고 생각한다면 디스코드 채팅 활용
