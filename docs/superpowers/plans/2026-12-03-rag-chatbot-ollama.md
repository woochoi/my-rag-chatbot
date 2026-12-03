# RAG 안내 챗봇 (Ollama 방식) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 내 주제의 공개 자료로 답하고, 출처 칩과 자동 판정 배지를 보여 주는 RAG 안내 챗봇을 만들어 GitHub Pages에 배포하고 평가합니다.

**Architecture:** 청크(`chunks.json`)를 Ollama `embeddinggemma`로 미리 임베딩해 `moducon-docs.json`에 저장합니다. 브라우저 앱은 질문도 같은 Ollama 엔드포인트로 임베딩하고, 코사인 상위 10개와 BM25 상위 5개를 합쳐 프롬프트를 조립합니다. 같은 Ollama의 `gpt-oss:20b`가 스트리밍으로 답변하고, 끝나면 판정 JSON을 돌려줍니다. 임베딩·검색·프롬프트·스트림 파싱·판정 검증은 순수 함수로 나눠 Vitest로 테스트합니다.

**Tech Stack:** Node 24, Vite + React + TypeScript, Vitest, Ollama 0.40 이상(OpenAI 호환 `/v1`), GitHub Actions + Pages

**Spec:** `/Users/woochoi/1_AI_AGENT_03/0_LMS/04_프롬프트 엔지니어링/05_RAG 가이드 챗봇을 만들고 배포 평가하기.pdf` (이하 "PDF")와, Task 2에서 작성할 `PRD.md`. **PDF와 다른 부분은 루트 `CLAUDE.md`가 우선해요.**

## Global Constraints

- PDF와 다른 점은 하나예요. 임베딩을 브라우저 ONNX가 아니라 **Ollama `embeddinggemma`(768차원)**로 하며, 문서와 질문 모두 같은 엔드포인트·모델·접두어를 써요.
- 답변과 판정은 **Ollama `gpt-oss:20b`**만 써요. Qwen 계열 모델은 이 프로젝트에서 쓰지 않아요.
- API 기본 주소는 `http://localhost:11434/v1`이고, 키는 아무 값(`ollama`)이나 넣어요. 주소와 모델명만 `localStorage`에 저장해요. **키는 코드·번들·README에 절대 넣지 않아요.**
- 청크 필드는 `id`, `text`(최소 120자), `url`, `section`, `vector`(768개, L2 길이 1)예요. ID 형식은 `MC-001`이고, 한 번 붙인 ID는 바꾸지 않아요. 청크 수는 `PRD.md` 5장을 따라요. 핵심 조문 15개를 항 단위로 나누기 때문에 15개를 넘어요.
- 파일 위치는 PDF를 따라요. 청크는 `app/public/chunks.json`, 벡터를 붙인 결과는 `app/public/moducon-docs.json`이에요.
- 검색은 벡터 상위 10개에, 겹치지 않는 양수 점수 BM25 후보를 최대 5개 더해요. BM25는 청크 본문만 검색해요. 벡터 1위 코사인이 0.55보다 낮으면 "근거 약함"이에요. 0.55는 초기값이고, Task 8에서 다시 측정해요.
- 프롬프트의 청크 형식은 `[ID | section] 본문`이에요. 인용은 `[ID]`로 하고, `url`은 프롬프트에 넣지 않아요. 시각은 한국 시간(KST)으로 해석해요.
- 판정 요청은 `stream:false`, `response_format:{type:"json_object"}`, `temperature:0`이고, 응답 필드는 `grounded`, `noHalluc`, `cited`, `refusal`, `score`(0~100 정수), `comment` 여섯 개예요.
- 배포 주소에서 Ollama를 쓰려면 Mac에 `OLLAMA_ORIGINS="https://<계정>.github.io"` 설정이 필요해요.

## Review Focus

1. **Ollama가 꺼져 있거나 모델이 설치되지 않은 경우:** "연결 실패"와 "모델 없음(어느 모델인지)"을 나눠서 배너로 보여 주고, 재시도 버튼을 띄워야 해요. → Task 1 `checkConnection` 테스트
2. **gpt-oss가 생각하는 동안 `delta.content`가 비고 `delta.reasoning`만 오는 경우:** reasoning은 답변에 붙이지 않고, 그동안 "응답 없음"으로 잘못 처리하지 않아야 해요. → Task 5 `parseSSE` 테스트
3. **문서 벡터와 질문 벡터의 모델이나 차원이 다른 경우:** 예를 들어 예전 ONNX 벡터가 남아 있을 때예요. 조용히 엉뚱한 결과를 내지 말고, 검색을 막고 "벡터를 다시 만드세요"라고 알려야 해요. → Task 4 `assertStoreCompatible` 테스트
4. **배포 주소에서 CORS로 막힌 경우:** `fetch`의 `TypeError`를 일반 오류가 아니라 "OLLAMA_ORIGINS 확인" 안내로 보여 줘야 해요. → Task 1 `checkConnection` 테스트
5. **판정 응답이 JSON이 아니거나 필드가 빠진 경우, `finish_reason`이 `length`인 경우:** 판정 오류 배지를 띄우되, 이미 받은 답변과 출처는 그대로 남겨야 해요. → Task 7 `parseJudge` 테스트

---

## 공통 타입 (`app/src/lib/types.ts`, Task 1에서 생성)

```ts
export type Chunk = { id: string; text: string; url: string; section: string };
export type DocChunk = Chunk & { vector: number[] };
export type DocStore = {
  meta: { embedModel: string; dim: number; docPrefix: string; queryPrefix: string; createdAt: string };
  chunks: DocChunk[];
};
export type ApiConfig = { baseUrl: string; apiKey: string; chatModel: string; embedModel: string };
export type SearchHit = { chunk: DocChunk; score: number; method: "vector" | "bm25" };
export type SearchResult = { hits: SearchHit[]; topCosine: number; weak: boolean };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type Judge = { grounded: boolean; noHalluc: boolean; cited: boolean; refusal: boolean; score: number; comment: string };
```

## 파일 구조

```
my-rag-chatbot/
├─ PRD.md                         # Task 2
├─ README.md                      # Task 8, 9
├─ .github/workflows/deploy.yml   # Task 9
└─ app/
   ├─ vite.config.ts              # base 경로 (Task 9)
   ├─ public/chunks.json          # Task 2
   ├─ public/moducon-docs.json    # Task 3 (생성물)
   ├─ scripts/
   │  ├─ check-ollama.ts          # Task 1 연결 점검
   │  ├─ embed-docs.ts            # Task 3 문서 임베딩
   │  ├─ check-retrieval.ts       # Task 4 검색 점검 (--hybrid)
   │  └─ rejudge.ts               # Task 8 재판정
   └─ src/
      ├─ config/domain.ts         # PRD의 도메인 이름·소개·범위 밖 안내 문구
      ├─ lib/types.ts
      ├─ lib/api.ts               # checkConnection, httpErrorMessage
      ├─ lib/chunks.ts            # validateChunks
      ├─ lib/embed.ts             # 접두어, 정규화, embedTexts
      ├─ lib/search.ts            # cosine, tokenize, bm25Scores, hybridSearch
      ├─ lib/prompt.ts            # buildMessages
      ├─ lib/stream.ts            # parseSSE, streamChat
      ├─ lib/judge.ts             # buildJudgeMessages, parseJudge, judgeAnswer
      └─ components/              # SettingsPanel, ChatView, SourceChips, JudgeBadge, Banner
```

`scripts/*.ts`는 Node 24의 TypeScript 타입 제거 기능으로 `node scripts/x.ts` 형태로 바로 실행하고, `src/lib/*.ts`를 `.ts` 확장자로 import해요. 그래서 `lib`에는 enum처럼 지울 수 없는 문법을 쓰지 않아요.

---

### Task 1: 환경 준비, 앱 골격, 연결 점검

**Files:**
- Create: `app/` (Vite react-ts 템플릿), `app/src/lib/types.ts`, `app/src/lib/api.ts`, `app/scripts/check-ollama.ts`, `.gitignore`
- Test: `app/src/lib/api.test.ts`

**Interfaces:**
- Produces: `checkConnection(cfg: ApiConfig): Promise<{ ok: boolean; models: string[]; missing: string[]; error?: "network" | "auth" | "notfound" | "server" }>`, `httpErrorMessage(status: number): string`, `authHeaders(cfg: ApiConfig): Record<string, string>`

- [ ] **Step 1:** 모델을 받아요. `ollama pull gpt-oss:20b`, `ollama pull embeddinggemma`를 실행하고, `ollama list`에 두 모델이 보이는지 확인해요.
- [ ] **Step 2:** Ollama Settings에서 컨텍스트 길이를 16k로 올려요. 청크 15개, 지시문, 추론 과정이 들어가요.
- [ ] **Step 3:** `git init`을 하고 루트에 `npm create vite@latest app -- --template react-ts`를 실행해요. 이어서 `app/`에서 `npm i -D vitest`를 하고, `package.json`의 scripts에 `"test": "vitest run"`을 넣어요.
- [ ] **Step 4: 실패하는 테스트 작성** (`fetch`는 `vi.stubGlobal`로 대체)

```ts
test("두 모델이 있으면 ok", async () => { /* /models → data:[{id:"gpt-oss:20b"},{id:"embeddinggemma:latest"}] */
  expect(await checkConnection(cfg)).toEqual({ ok: true, models: [...], missing: [] }); });
test("embeddinggemma가 없으면 missing에 이름", async () => { expect(r.missing).toEqual(["embeddinggemma"]); expect(r.ok).toBe(false); });
test("fetch TypeError면 network", async () => { expect(r.error).toBe("network"); });
test("401이면 auth", async () => { expect(r.error).toBe("auth"); });
test("httpErrorMessage(429)는 '잠시 후 재시도'를 포함", () => { expect(httpErrorMessage(429)).toContain("잠시 후"); });
test("Ollama 주소의 authHeaders는 Bearer 키만", () => { expect(authHeaders(cfg)).toEqual({ Authorization: "Bearer ollama" }); });
test("ngrok 주소일 때만 ngrok-skip-browser-warning 추가", ...);
```

- [ ] **Step 5:** `npm test`를 실행해서 실패하는지 확인해요.
- [ ] **Step 6:** `api.ts`를 구현해요. 모델명은 `:latest` 태그를 떼고 비교해요. `network` 오류의 안내 문구에는 "Ollama 실행 여부와 OLLAMA_ORIGINS를 확인하세요"를 넣어요. 404, 5xx 문구는 PDF Task 5의 HTTP 오류 목록을 따라요.
- [ ] **Step 7:** `npm test`가 통과하는지 확인해요.
- [ ] **Step 8:** `node scripts/check-ollama.ts`를 실행해요. 실제 Ollama에 연결해서 모델 두 개가 확인되고 `/embeddings` 응답 길이가 768이면 통과예요.
- [ ] **Step 9:** 커밋해요. `git commit -m "chore: scaffold app and Ollama connection check"`

### Task 2: PRD와 청크 수집

**Files:**
- Create: `PRD.md`, `app/src/config/domain.ts`, `app/public/chunks.json`, `app/src/lib/chunks.ts`, `app/scripts/export-chunks.ts`
- Test: `app/src/lib/chunks.test.ts`

**Interfaces:**
- Produces: `validateChunks(raw: unknown): { chunks: Chunk[]; errors: string[] }`, `DOMAIN` 상수(`{ name: string; intro: string; sourceScope: string; outOfScopeMessage: string }`)

- [ ] **Step 1:** **[사용자]** 주제를 정하고 PDF의 여덟 질문에 답해 `PRD.md`를 써요. 목표, 비목표, 수용 기준(질문과 기대 결과를 짝지어서)을 담고, 정하지 못한 항목은 `[결정 필요]`로 둬요. 이어서 PDF 실습 1의 검토 프롬프트로 Claude에게 검토를 받아요.
- [ ] **Step 2: 실패하는 테스트 작성**

```ts
test("text가 120자 미만이면 오류", () => { expect(validateChunks([{...ok, text: "짧음"}]).errors[0]).toContain("MC-001"); });
test("id 중복이면 오류", ...); test("url이 https://가 아니면 오류", ...);
test("text가 '개인정보 보호법 제N조(' 또는 '개인정보 보호법 시행령 제N조(' 머리말로 시작하지 않으면 오류", ...);
test("url이 https://ismsp-study-class.vercel.app/articles/{law|decree}/ 로 시작하지 않으면 오류", ...);
test("section이 '법 ' 또는 '시행령 '으로 시작하지 않으면 오류", ...);
test("머리말의 법령 구분, section의 구분, url의 law|decree가 서로 맞지 않으면 오류", ...);
test("실제 chunks.json이 오류 없이 통과", async () => { expect(validateChunks(JSON.parse(await readFile("public/chunks.json","utf8"))).errors).toEqual([]); });
```

- [ ] **Step 3:** `npm test`를 실행해서 실패하는지 확인해요.
- [ ] **Step 4:** `validateChunks`를 구현해요. 필드 존재 여부, `/^MC-\d{3}$/` 형식, 120자 이상, 조문 머리말, 조문 페이지 URL, 중복 ID를 검사해요. 개수는 검사하지 않아요.
- [ ] **Step 5:** `app/scripts/export-chunks.ts`를 만들어요. study-class DB를 읽기 전용(`default_transaction_read_only=on`)으로 조회해서 `PRD.md` 4장의 법 조문 15개와 시행령 조문 19개를 5장 규칙(항 단위, 짧은 항 합치기, 법령별 머리말, 법 먼저 번호 붙이기)대로 나눈 뒤 `public/chunks.json`에 써요. 접속 정보는 `DATABASE_URL` 환경 변수로만 받아요. 이어서 **사용자가 청크 몇 개를 골라 조문 페이지와 대조**하고, PRD 내용으로 `domain.ts`를 채워요.
- [ ] **Step 6:** `npm test`가 통과하는지 확인해요.
- [ ] **Step 7:** 커밋해요. `git commit -m "docs: PRD and source chunks"`

### Task 3: Ollama 임베딩 모듈과 문서 벡터 생성

**Files:**
- Create: `app/src/lib/embed.ts`, `app/scripts/embed-docs.ts`, `app/public/moducon-docs.json`(생성물)
- Test: `app/src/lib/embed.test.ts`

**Interfaces:**
- Consumes: `Chunk`, `ApiConfig`, `authHeaders` (Task 1), `validateChunks` (Task 2)
- Produces: `QUERY_PREFIX = "task: search result | query: "`, `formatDoc(c: Chunk): string` (결과는 `title: ${c.section} | text: ${c.text}`), `formatQuery(q: string): string`, `l2normalize(v: number[]): number[]`, `embedTexts(cfg: ApiConfig, inputs: string[]): Promise<number[][]>`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("formatQuery에 질의 접두어", () => { expect(formatQuery("모두콘이 뭐야?")).toBe("task: search result | query: 모두콘이 뭐야?"); });
test("formatDoc에 section 제목", () => { expect(formatDoc(c)).toBe("title: 모두콘 소개 | text: " + c.text); });
test("l2normalize 후 길이 1", () => { const v = l2normalize([3,4]); expect(Math.hypot(...v)).toBeCloseTo(1, 6); });
test("embedTexts는 POST {baseUrl}/embeddings {model, input}을 보내고 정규화된 768차원 반환", ...);
test("응답 차원이 768이 아니면 throw '임베딩 차원 불일치'", ...);
test("NaN이 섞이면 throw", ...);
```

- [ ] **Step 2:** `npm test`를 실행해서 실패하는지 확인해요.
- [ ] **Step 3:** `embed.ts`를 구현해요. 엔드포인트는 OpenAI 호환 `POST {baseUrl}/embeddings`이고 응답의 `data[i].embedding`을 써요. 차원은 768로 고정하고, 응답이 이미 정규화돼 있어도 `l2normalize`를 한 번 더 적용해요.
- [ ] **Step 4:** `npm test`가 통과하는지 확인해요.
- [ ] **Step 5:** `embed-docs.ts`를 구현해요. `chunks.json`을 `validateChunks`로 검사하고, 오류가 있으면 종료해요. 그다음 `formatDoc`으로 한 번에 임베딩해서 `DocStore`(meta에 `embedModel`, `dim: 768`, 두 접두어, `createdAt`)를 `public/moducon-docs.json`에 써요. 주소와 모델은 환경 변수 `OLLAMA_BASE_URL`(기본 `http://localhost:11434/v1`)과 `EMBED_MODEL`(기본 `embeddinggemma`)로 받아요.
- [ ] **Step 6:** `node scripts/embed-docs.ts`를 실행해요. 출력에 `N개 청크, 768차원, L2 길이 1.000±0.001`이 나오면 통과예요.
- [ ] **Step 7:** 커밋해요. `git commit -m "feat: Ollama embeddinggemma document vectors"`

### Task 4: 하이브리드 검색과 검색 점검

**Files:**
- Create: `app/src/lib/search.ts`, `app/scripts/check-retrieval.ts`
- Test: `app/src/lib/search.test.ts`

**Interfaces:**
- Consumes: `DocStore`, `formatQuery`, `embedTexts` (Task 3)
- Produces: `cosine(a: number[], b: number[]): number`, `tokenize(text: string): string[]`, `bm25Scores(query: string, chunks: DocChunk[]): number[]`, `assertStoreCompatible(store: DocStore, embedModel: string): void`, `hybridSearch(qVec: number[], query: string, store: DocStore, opts?: { vectorK?: number; bm25K?: number; weakThreshold?: number }): SearchResult` (기본값 10, 5, 0.55)

- [ ] **Step 1: 실패하는 테스트 작성** (작은 가짜 저장소, 3차원 벡터)

```ts
test("벡터 상위 vectorK개가 method:'vector', 코사인 내림차순", ...);
test("BM25는 벡터 결과와 겹치지 않는 양수 점수 후보만 최대 bm25K개, 점수는 그중 최대값으로 나눠 최고가 1", ...);
test("tokenize는 한 글자 토큰과 불용어 제거", () => { expect(tokenize("모두콘 은 어디 서 열려?")).not.toContain("은"); });
test("질문 토큰이 본문 토큰 일부와 일치해도 BM25 점수 > 0", () => { /* "모두콘" vs "모두콘은" */ });
test("BM25는 청크 ID를 검색하지 않음", () => { expect(bm25Scores("MC-003", chunks).every(s => s === 0)).toBe(true); });
test("topCosine 0.54면 weak:true, 0.55면 false", ...);
test("store.meta.embedModel이 다르거나 dim≠768이면 assertStoreCompatible가 '벡터를 다시 만드세요' throw", ...);
```

- [ ] **Step 2:** `npm test`를 실행해서 실패하는지 확인해요.
- [ ] **Step 3:** `search.ts`를 구현해요. BM25는 k1=1.2, b=0.75, 띄어쓰기와 문장부호 기준 토큰화, 짧은 한국어 불용어 목록(`은,는,이,가,을,를,에,의,뭐야,어디` 등)을 써요. 벡터는 이미 정규화돼 있으니 `cosine`은 내적으로 계산해요. PDF의 "벡터 11위부터 보충"은 생략해요.
- [ ] **Step 4:** `npm test`가 통과하는지 확인해요.
- [ ] **Step 5:** `check-retrieval.ts`를 구현해요. `node scripts/check-retrieval.ts [--hybrid] "질문1" "질문2"`를 실행하면 질문마다 상위 10개(11위가 있으면 포함)의 `ID | method | score`와 `topCosine`, `weak`를 출력해요.
- [ ] **Step 6:** 자료 안 질문과 자료 밖 질문으로 실행하고, 두 질문의 `topCosine`을 기록해 둬요. Task 8의 임계값 측정에 쓸 값이에요.
- [ ] **Step 7:** 커밋해요. `git commit -m "feat: hybrid vector + BM25 retrieval"`

### Task 5: 프롬프트 조립과 스트리밍

**Files:**
- Create: `app/src/lib/prompt.ts`, `app/src/lib/stream.ts`
- Test: `app/src/lib/prompt.test.ts`, `app/src/lib/stream.test.ts`

**Interfaces:**
- Consumes: `SearchResult`, `DOMAIN`, `authHeaders`, `httpErrorMessage`
- Produces: `buildMessages(query: string, result: SearchResult, now: Date): ChatMessage[]`, `parseSSE(buffer: string): { events: SSEEvent[]; rest: string }` (`SSEEvent = { type: "delta"; text: string } | { type: "done" } | { type: "error"; message: string }`), `streamChat(cfg: ApiConfig, messages: ChatMessage[], signal: AbortSignal, onDelta: (t: string) => void): Promise<{ status: "done" | "aborted" | "truncated" }>`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("청크는 '[MC-001 | 모두콘 소개] 본문' 형식, url은 포함하지 않음", () => { expect(user).toContain("[MC-001 | 모두콘 소개] "); expect(user).not.toContain(chunk.url); });
test("system에 [ID] 인용 규칙과 '자료에 없으면 찾지 못했다고 답' 규칙", ...);
test("system에 '법 제N조'와 '시행령 제N조'를 구분해 표기하라는 규칙", ...);
test("KST 시각이 '2026-12-03 10:12 (KST)' 형식으로 들어감", () => { /* now = 2026-12-03T01:12:00Z */ });
test("weak:true일 때만 근거 약함 안내 줄 포함", ...);
test("parseSSE: 두 조각으로 나뉜 data 줄을 rest로 이어 붙임", ...);
test("parseSSE: data: [DONE] → done", ...);
test("parseSSE: delta.reasoning만 있는 프레임은 이벤트 없음 (content만 delta)", ...);
test("parseSSE: {error:{message}} → error 이벤트", ...);
test("streamChat: [DONE] 없이 끝나면 truncated, abort하면 aborted, 이미 받은 delta는 onDelta로 전달됨", ...);
test("streamChat: 본문에 model, messages, stream:true", ...);
```

- [ ] **Step 2:** `npm test`를 실행해서 실패하는지 확인해요.
- [ ] **Step 3:** `prompt.ts`와 `stream.ts`를 구현해요. 근거 약함 문구와 system 문구는 PDF 6장 "근거가 약할 때 프롬프트에 덧붙일 문구" 예시에서 도메인 이름만 `DOMAIN.name`으로 바꿔요. `streamChat`은 `response.ok`가 아니면 `httpErrorMessage`로 throw해요.
- [ ] **Step 4:** `npm test`가 통과하는지 확인해요.
- [ ] **Step 5:** 커밋해요. `git commit -m "feat: prompt assembly and SSE streaming"`

### Task 6: 화면 (설정, 질문·답변, 출처, 배너)

**Files:**
- Create: `app/src/components/SettingsPanel.tsx`, `ChatView.tsx`, `SourceChips.tsx`, `Banner.tsx`
- Modify: `app/src/App.tsx`

**Interfaces:**
- Consumes: Task 1, 3, 4, 5의 모든 lib 함수
- Produces: `window.questionVector: number[]` (마지막 질문 벡터, 디버깅용)

- [ ] **Step 1:** 첫 화면을 만들어요. `DOMAIN.intro`, 자료 범위, 범위 밖 처리 안내를 보여 주고, 주소(`/v1`까지)·키·답변 모델(기본 `gpt-oss:20b`)·임베딩 모델(기본 `embeddinggemma`) 입력 칸을 둬요. 주소와 두 모델명만 `localStorage`에 저장하고 키는 저장하지 않아요.
- [ ] **Step 2:** 연결 상태를 보여 줘요. 시작할 때와 재시도 버튼을 누를 때 `checkConnection`을 불러서 `network`, `auth`, `missing`을 각각 다른 배너 문구로 보여 줘요. 앱이 시작될 때 `moducon-docs.json`을 불러와 `assertStoreCompatible`로 검사하고, 실패하면 배너를 띄워요.
- [ ] **Step 3:** 질문 흐름을 만들어요. 임베딩 → 검색 → 생성 단계를 화면에 표시하고, 스트리밍 답변과 중지 버튼(AbortController)을 넣어요. `truncated`면 "응답이 중단됨"을 표시해요. 중지하거나 오류가 나도 부분 답변과 출처는 남겨요. 30초 동안 delta가 없으면 "응답 없음(생각 중일 수 있어요)"을 표시하되 요청은 끊지 않아요.
- [ ] **Step 4:** 출처 칩을 만들어요. 청크 ID, section, method, score를 보여 주고, "원문 보기"를 누르면 `url`을 새 탭으로 열어요. `weak`면 근거 약함 경고를 띄워요.
- [ ] **Step 5:** 화면에서 확인해요. `npm run dev`를 실행하고 Chrome에서 PRD 수용 기준의 질문을 보내요. 자료 안 질문에는 `[ID]`가 붙은 스트리밍 답변과 출처 칩이 나와야 해요. 자료 밖 질문에는 "찾지 못했다"는 답이 나와야 해요. Ollama를 끈 상태에서는 연결 실패 배너와 재시도 버튼이 보여야 해요.
- [ ] **Step 6:** 커밋해요. `git commit -m "feat: chat UI with sources and connection banner"`

### Task 7: 자동 판정 배지

**Files:**
- Create: `app/src/lib/judge.ts`, `app/src/components/JudgeBadge.tsx`
- Modify: `app/src/components/ChatView.tsx`
- Test: `app/src/lib/judge.test.ts`

**Interfaces:**
- Consumes: `SearchHit`, `ApiConfig`, `authHeaders`
- Produces: `buildJudgeMessages(query: string, hits: SearchHit[], answer: string): ChatMessage[]`, `parseJudge(content: string, finishReason: string): Judge`, `judgeAnswer(cfg: ApiConfig, query: string, hits: SearchHit[], answer: string): Promise<{ judge: Judge; input: object }>`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("parseJudge: 여섯 필드가 맞으면 Judge 반환", ...);
test("parseJudge: score가 0~100 정수가 아니면 throw", ...);
test("parseJudge: finish_reason이 'length'면 throw '판정 오류: length'", ...);
test("parseJudge: JSON 앞뒤에 텍스트가 섞이면 첫 {...}만 추출", ...);
test("judgeAnswer: 본문에 stream:false, temperature:0, response_format json_object, reasoning_effort 'low'", ...);
test("judgeAnswer: 400이면 reasoning_effort를 빼고 재시도하고, 다시 400이면 response_format도 빼고 '반드시 JSON 객체 하나로만 답하세요'를 덧붙여 재시도", ...);
```

- [ ] **Step 2:** `npm test`를 실행해서 실패하는지 확인해요.
- [ ] **Step 3:** `judge.ts`를 구현해요. 판정 프롬프트는 PDF 7장의 문구를 그대로 쓰고, 근거는 검색 순서대로 `[ID | section] 본문`으로 넣어요.
- [ ] **Step 4:** `npm test`가 통과하는지 확인해요.
- [ ] **Step 5:** 판정 배지를 연결해요. 답변이 끝나면 `judgeAnswer`를 불러 점수와 평어 배지를 표시해요. 상세 보기에서는 판정 결과 JSON과 입력 JSON(질문, 청크, 답변)을 각각 복사할 수 있게 해요. 실패하면 `judgeError` 배지를 띄우고, 답변은 그대로 남겨요.
- [ ] **Step 6:** 화면에서 확인해요. 자료 밖 질문(예: "내일 날씨 어때?")을 보냈을 때 배지 상세에 `refusal:true`가 나와야 해요. Network 탭에서 판정 응답의 `choices[0].message.content`가 JSON인지 확인해요.
- [ ] **Step 7:** 커밋해요. `git commit -m "feat: LLM judge badge"`

### Task 8: 평가 실험과 임계값 다시 맞추기

**Files:**
- Create: `app/scripts/rejudge.ts`, `README.md`

- [ ] **Step 1:** Q1~Q9를 고정해요. 자료에 답이 있는 질문, 일부만 답할 수 있는 경계 질문, 자료 밖 질문을 세 개씩 골라 README에 적어요.
- [ ] **Step 2:** 임계값을 다시 맞춰요. `node scripts/check-retrieval.ts`로 Q1~Q9의 `topCosine`을 기록해요. 자료 밖 질문은 모두 경고가 뜨고 자료 안 질문은 뜨지 않도록 `weakThreshold`를 정해서 `search.ts`의 기본값과 README에 적어요. 두 집합이 겹치면 겹친다는 사실을 README에 그대로 남겨요.
- [ ] **Step 3:** 현재 설정으로 Q1~Q9를 보내요. 답변, 근거 청크, 판정 여섯 필드, 직접 매긴 루브릭 점수(지표 3~5개)를 README에 기록해요.
- [ ] **Step 4:** `rejudge.ts`를 구현해요. `node scripts/rejudge.ts saved-input.json`을 실행하면 저장한 입력으로 재판정해요. 주소, 키, 모델은 인자나 환경 변수로만 받고 파일에 저장하지 않아요.
- [ ] **Step 5:** 변수를 **하나만** 바꿔서 Q1~Q9를 같은 순서로 다시 보내요. 가져올 청크 수, 합치는 방식(RRF), 프롬프트 문구 중 하나예요. 바꾸기 전후를 비교해서 README에 적고, 동료 의견(없으면 "피드백 대기")도 함께 적어요.
- [ ] **Step 6:** 커밋해요. `git commit -m "docs: evaluation results and threshold calibration"`

### Task 9: GitHub Pages 배포

**Files:**
- Modify: `app/vite.config.ts` (`base: "/<저장소명>/"`), `README.md`
- Create: `.github/workflows/deploy.yml`

- [ ] **Step 1:** PRD의 `[결정 필요]`를 모두 채우고, 배포 전 Q1~Q9 점수를 README에 적어요.
- [ ] **Step 2:** `npm run build`를 실행해서 `app/dist/`가 생기는지 확인해요. 키가 번들에 들어가지 않았는지 `grep -r "Bearer " app/dist`로 확인해요. 결과가 템플릿 문자열뿐이어야 해요.
- [ ] **Step 3:** PDF 9장을 따라 워크플로를 만들어요. Vite 워크플로 예시에 `working-directory: app`, `cache-dependency-path: app/package-lock.json`, 업로드 경로 `app/dist`를 넣어요.
- [ ] **Step 4:** **[사용자 확인 후]** `gh repo create`로 저장소를 만들고 push해요. Settings → Pages → Source를 GitHub Actions로 설정해요.
- [ ] **Step 5:** Mac에서 `launchctl setenv OLLAMA_ORIGINS "https://<계정>.github.io"`를 실행하고 Ollama를 재시작해요.
- [ ] **Step 6:** 배포 주소에서 확인해요. Network 탭에서 `moducon-docs.json`이 200 또는 304로 오는지 봐요. Q1~Q9를 다시 보내고, Ollama를 끄면 배너와 재시도 버튼이 뜨는지 확인해요. README에 사용법(주소, 키, 모델명, OLLAMA_ORIGINS, "이 앱은 방문자 PC의 로컬 Ollama를 사용합니다")을 적어요.
- [ ] **Step 7:** 커밋하고 push해요. `git commit -m "ci: deploy to GitHub Pages"`
