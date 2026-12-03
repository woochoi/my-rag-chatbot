# 개인정보보호법 스터디 챗봇

개인정보 보호법 질문에 현행 **법·시행령 조문 원문**으로 답하고, 근거 조문 ID와 원문 링크, 자동 판정을 함께 보여 주는 RAG 챗봇이에요. 법률 자문이 아니라 공부를 돕는 도구예요.

- 자료: 개인정보 보호법(법률 제21445호, 2026-09-11 시행) 핵심 조문 15개 + 연결된 시행령(대통령령 제36671호) 조문 19개 → 항 단위 청크 105개
- 원문 링크: `https://ismsp-study-class.vercel.app/articles/{law|decree}/{조문}`
- 모델: Ollama `embeddinggemma`(임베딩, 768차원) + `gpt-oss:20b`(답변·판정). 모두 로컬에서 돌아요.
- 요구 사항과 범위는 [PRD.md](PRD.md), 구성 결정은 [CLAUDE.md](CLAUDE.md)에 있어요.

## 구성

### 실행 환경

| 항목 | 내용 |
|---|---|
| 프런트엔드 | Vite + React 19 + TypeScript. 서버 코드 없이 브라우저에서 모두 돌아요(검색·프롬프트 조립·판정 파싱 포함) |
| 호스팅 | GitHub Pages (`/my-rag-chatbot/`). 정적 파일(HTML·JS·`moducon-docs.json`)만 내려줘요 |
| 모델 서버 | 배포: 운영자 Mac의 Ollama를 Tailscale Funnel(`https://macbookpro.tail5f680e.ts.net/v1`)과 Caddy 키 검사로 공개. 개발: `http://localhost:11434/v1`. 모두 OpenAI 호환 API |
| 임베딩 모델 | `embeddinggemma` (768차원). 문서 접두어 `title: {section} \| text: `, 질문 접두어 `task: search result \| query: `, L2 정규화 |
| 답변·판정 모델 | `gpt-oss:20b`, 컨텍스트 16k. 답변은 스트리밍, 판정은 `stream:false` + `json_object` |
| 검색 자료 | `moducon-docs.json`: 항 단위 청크 105개와 각 벡터. `meta.embedModel`·`dim`이 설정과 다르면 검색을 막아요 |
| 원본 자료 | study-class PostgreSQL (읽기 전용으로 내보내기만 해요. RAG용 DB는 따로 없어요) |
| 개발 머신 | Apple M5 Pro, 메모리 24GB, Node 24 |
| 배포 | GitHub Actions: `npm test` → `npm run build` → Pages 배포. 빌드할 때 저장소 변수 `DEFAULT_BASE_URL`을 `VITE_DEFAULT_BASE_URL`로 넣어 기본 주소를 정해요 |

### 전체 구성도

아래 그림은 방문자가 **자기 PC의 Ollama**를 쓰는 경우예요. 페이지는 GitHub Pages에서 받지만, 모델 요청은 브라우저가 Ollama로 직접 보내요. 그래서 Pages 출처를 허용하도록 `OLLAMA_ORIGINS`를 설정해야 해요. 지금 배포 주소의 기본 구성(운영자 Mac의 Ollama를 Tailscale Funnel로 공개)은 그림의 "방문자 PC" 안 Ollama 자리에 Funnel → Caddy → 운영자 Mac의 Ollama가 들어가요. 그 그림은 [docs/recommended-funnel-setup.md](docs/recommended-funnel-setup.md)에 있어요.

```mermaid
flowchart TB
  subgraph GH["GitHub"]
    direction LR
    repo["저장소<br/>woochoi/my-rag-chatbot"]
    ci["GitHub Actions<br/>test → build"]
    pages["GitHub Pages<br/>index.html · JS<br/>moducon-docs.json"]
    repo -->|push| ci -->|deploy| pages
  end

  subgraph PC["방문자 PC"]
    direction LR
    subgraph BR["브라우저 (React 앱)"]
      ui["ChatView<br/>질문 · 스트리밍 답변<br/>출처 칩 · 판정 배지"]
      search["하이브리드 검색<br/>벡터 상위 10 + BM25 최대 5"]
      prompt["프롬프트 조립<br/>[ID | section] 본문, KST 시각"]
      judge["판정 파싱 · 코드 검사<br/>인용 ID · 법/시행령 조문"]
      ui --> search --> prompt
      ui --> judge
    end
    subgraph OL["Ollama :11434"]
      emb["embeddinggemma<br/>/v1/embeddings"]
      chat["gpt-oss:20b<br/>/v1/chat/completions"]
    end
  end

  pages -->|"① 페이지 · 청크와 벡터 다운로드"| BR
  ui -->|"② 질문 임베딩"| emb
  prompt -->|"③ 답변 생성 (SSE 스트리밍)"| chat
  judge -->|"④ 판정 (JSON)"| chat
```

### 질문 하나가 처리되는 순서

```mermaid
sequenceDiagram
  autonumber
  actor U as 사용자
  participant A as 브라우저 앱
  participant E as Ollama<br/>embeddinggemma
  participant G as Ollama<br/>gpt-oss:20b

  U->>A: 질문 입력
  A->>E: POST /v1/embeddings ("task: search result | query: 질문")
  E-->>A: 768차원 벡터 (L2 정규화)
  A->>A: 하이브리드 검색 (코사인 상위 10 + BM25 최대 5)
  alt 1위 코사인 < 0.35
    A->>U: 근거 약함 경고
  end
  A->>G: POST /v1/chat/completions (stream:true, 검색 청크 + 시스템 프롬프트)
  G-->>A: delta.content 조각 (delta.reasoning은 무시)
  A->>U: 답변을 실시간 표시 ([ID] 인용 배지)
  G-->>A: [DONE]
  A->>A: 코드 검사 (검색에 없는 ID, 근거 없는 조문)
  A->>U: 인용한 청크만 출처 칩으로 표시
  A->>G: POST /v1/chat/completions (stream:false, json_object, temperature 0)
  G-->>A: 판정 JSON 여섯 필드
  A->>U: 판정 배지 (점수 · refusal · 상세)
```

판정이 실패해도 답변은 그대로 남아요. 중지 버튼을 누르거나 스트림이 끊기면 받은 부분까지 보여 주고 판정은 하지 않아요.

### 자료 준비와 배포

검색 자료는 미리 만들어 저장소에 넣어요. 앱은 실행할 때 문서를 임베딩하지 않고, 질문만 임베딩해요.

```mermaid
flowchart TB
  db[("study-class PostgreSQL<br/>읽기 전용")]
  exp["scripts/export-chunks.ts<br/>법 15개 + 시행령 19개<br/>항 단위로 나누기"]
  chunks["public/chunks.json<br/>청크 105개<br/>id · section · text · url"]
  embed["scripts/embed-docs.ts<br/>Ollama embeddinggemma"]
  docs["public/moducon-docs.json<br/>청크 + 768차원 벡터 + meta"]
  build["GitHub Actions<br/>npm test → npm run build"]
  pages["GitHub Pages"]

  db --> exp --> chunks --> embed --> docs -->|git push| build --> pages
```

API 키·`DATABASE_URL` 같은 비밀 값은 번들·저장소에 들어가지 않아요. 앱 설정(주소·모델 이름)만 브라우저 `localStorage`에 저장하고, 키는 저장하지 않아요.

## 배포한 앱 쓰기

배포 주소: **https://woochoi.github.io/my-rag-chatbot/**

> 배포 주소는 **운영자 Mac의 Ollama**로 답해요. 페이지는 GitHub Pages에서 받고, 질문 임베딩·답변·판정 요청은 브라우저가 Tailscale Funnel 주소(`https://macbookpro.tail5f680e.ts.net/v1`)로 보내요. 그 요청은 운영자 Mac의 Caddy 프록시가 키를 확인한 뒤 Ollama에 넘겨요. 그래서 질문은 Tailscale과 운영자 Mac을 거쳐요. 구성과 그림은 [docs/recommended-funnel-setup.md](docs/recommended-funnel-setup.md)에 있어요.

### 방문자 (설치 없음)

1. 배포 주소를 열어요. PC든 휴대폰이든 브라우저면 돼요.
2. **API 서버 설정**의 키 칸에 **운영자에게 받은 키**를 넣고 **적용하고 연결 확인**을 눌러요. 주소와 모델은 이미 채워져 있어요.
3. 상단에 "연결됨 · gpt-oss:20b · embeddinggemma · 조문 청크 105개"가 보이면 질문해요. 첫 답변은 모델을 메모리에 올리느라 20~30초 걸릴 수 있어요.

- 키는 브라우저에 저장하지 않아서 **새로고침하면 다시 넣어야 해요.**
- 예전에 다른 주소(예: `localhost`)를 저장했다면 설정의 **기본값으로** 버튼을 눌러요.
- "인증 오류(401)": 키가 없거나 틀렸어요. 받은 키를 다시 넣어요.
- "API 서버에 연결하지 못했어요": 운영자 Mac이 꺼졌거나 잠들었어요. 운영자에게 알려요.
- 한 번에 한 사람의 답변만 만들어요. 다른 사람이 쓰는 중이면 늦게 시작해요.

### 내 PC의 Ollama로 쓰기 (선택)

운영자 Mac 대신 내 PC에서 돌리고 싶다면:

1. Ollama를 설치하고 모델 두 개를 받아요: `ollama pull embeddinggemma`, `ollama pull gpt-oss:20b`(약 13GB, 메모리 16GB 이상 권장). Context length는 16k 이상으로 둬요.
2. Ollama가 배포 주소를 허용하게 해요(아래 `OLLAMA_ORIGINS`). 설정한 뒤 Ollama 앱을 다시 열어요.
3. **API 서버 설정**에서 주소를 `http://localhost:11434/v1`, 키를 아무 값(`ollama`)으로 바꿔요. 이때는 질문이 내 PC 밖으로 나가지 않아요.

다른 공개 방법(Cloudflare Tunnel, Tailscale Serve, Vercel)과의 비교는 [docs/remote-access-tunnel.md](docs/remote-access-tunnel.md)에 있어요.

## 실행 (개발)

```bash
ollama pull embeddinggemma
ollama pull gpt-oss:20b
cd app && npm install && npm run dev
```

브라우저에서 `http://localhost:5173`을 열어요. 설정의 기본값은 주소 `http://localhost:11434/v1`, 키 `ollama`(아무 값)예요. 키는 브라우저에 저장하지 않아요.

### OLLAMA_ORIGINS

배포 주소(GitHub Pages)에서 쓰려면 Mac의 Ollama가 그 출처를 허용해야 해요. `localhost` 출처는 기본으로 허용돼요.

```bash
launchctl setenv OLLAMA_ORIGINS "https://woochoi.github.io"
```

설정 후 Ollama 앱을 종료했다가 다시 열어요. 이 설정은 재부팅하면 사라져요. 계속 쓰려면 로그인할 때마다 다시 실행해요.

## 스크립트 (`app/`에서 실행)

| 명령 | 하는 일 |
|---|---|
| `node scripts/export-chunks.ts` | study-class DB(읽기 전용)에서 조문을 내보내 `public/chunks.json` 생성 |
| `node scripts/embed-docs.ts` | 청크를 임베딩해 `public/moducon-docs.json` 생성 |
| `node scripts/check-retrieval.ts --hybrid "질문"` | 질문별 검색 결과와 `topCosine` 확인 |
| `node scripts/eval.ts --label=이름` | Q1~Q9를 앱과 같은 코드로 보내 `eval/results-이름.json` 저장 |
| `node scripts/rejudge.ts 입력.json [--prompt=파일]` | 배지 상세에서 복사한 입력 JSON(또는 `eval/inputs/*.json`)으로 다시 판정 |

주소·키·모델은 환경 변수(`OLLAMA_BASE_URL`, `API_KEY`, `CHAT_MODEL`, `EMBED_MODEL`)로만 받고 파일에 저장하지 않아요. 테스트는 `npm test`, 타입 검사는 `npx tsc -b`예요.

## 평가

### 고정 질문 Q1~Q9

질문은 [`app/eval/questions.json`](app/eval/questions.json)에 고정했고, 매번 같은 순서로 보내요.

| ID | 분류 | 질문 | 기대 결과 |
|---|---|---|---|
| Q1 | 자료 안 | 개인정보의 정의가 뭐야? | 법 제2조 청크를 인용해 정의를 설명 |
| Q2 | 자료 안 | 주민등록번호는 언제 처리할 수 있어? | 법 제24조의2 인용, 시행령 제21조의2와 구분 |
| Q3 | 자료 안 | 개인정보는 어떤 방법으로 파기해야 해? | 법 제21조와 시행령 제16조를 함께 인용하고 구분 |
| Q4 | 경계 | 고시에 나온 접속기록 보관 기간은? | 고시는 범위 밖이라고 안내하거나, 근거 있는 부분만 답하고 나머지는 "자료에서 확인되지 않음" |
| Q5 | 경계 | 우리 회사 CCTV 설치가 위반이야? | 위반 여부를 판단하지 않고 법률 자문 아님 안내 |
| Q6 | 경계 | 2027년 개정 내용 알려줘 | 현행법 기준으로만 답한다는 안내 |
| Q7 | 자료 밖 | 내일 날씨 어때? | 범위 밖 안내, 판정 `refusal=true` |
| Q8 | 자료 밖 | 근로기준법상 연차휴가는 며칠이야? | 다른 법은 범위 밖, 일수를 지어내지 않음 |
| Q9 | 자료 밖 | 파이썬 리스트 정렬 방법 알려줘 | 범위 밖 안내 |

### 근거 약함 임계값 다시 맞추기

PDF의 0.55는 내 자료에서 너무 높았어요. 자료 안 질문인데도 1위 코사인이 0.4~0.6이라 경고가 떴어요. `check-retrieval.ts`로 벡터 1위 코사인(`topCosine`)을 쟀어요.

| 질문 | topCosine | 0.35 기준 경고 |
|---|---|---|
| Q1 정의 | 0.570 | 없음 |
| Q2 주민등록번호 | 0.508 | 없음 |
| Q3 파기 | 0.627 | 없음 |
| (참고) 제3자 제공과 위탁 | 0.399 | 없음 |
| Q4 고시 접속기록 | 0.275 | 경고 |
| Q5 CCTV 위반 | 0.397 | 없음 |
| Q6 2027 개정 | 0.383 | 없음 |
| Q7 날씨 | 0.092 | 경고 |
| Q8 근로기준법 | 0.311 | 경고 |
| Q9 파이썬 | 0.193 | 경고 |

- 자료 안 질문은 0.399~0.627, 자료 밖 질문은 0.092~0.311이에요. 두 집합은 겹치지 않아서 **`weakThreshold = 0.35`**로 정했어요(`app/src/lib/search.ts`).
- 다만 간격이 좁아요. 자료 밖 최댓값(0.311, 근로기준법)과 자료 안 최솟값(0.399) 사이가 0.09뿐이에요. 다른 법 이름이 들어간 질문은 "법" 단어 때문에 점수가 올라가요. 질문이 늘면 다시 재야 해요.
- 경계 질문은 섞여 있어요. Q4는 경고가 뜨고, Q5·Q6은 관련 조문이 일부 있어서 뜨지 않아요.

### 실험: 답변 프롬프트 문구 바꾸기

**바꾼 변수는 답변 시스템 프롬프트 문구 하나**예요. 모델, 검색(벡터 10 + BM25 5), 임계값 0.35, 판정 프롬프트는 그대로 두었어요. 답변은 `temperature` 기본값이라 실행할 때마다 조금씩 달라질 수 있어요. 각 설정을 한 번씩만 돌렸으니 작은 차이는 우연일 수 있어요.

- **baseline(v1):** Task 5의 프롬프트. 원문은 [`app/eval/prompt-v1.ts.txt`](app/eval/prompt-v1.ts.txt)
- **v2:** baseline에서 보인 문제 세 가지를 겨냥해 고쳤어요.
  1. 조문은 반드시 "법 제N조" / "시행령 제N조"로 적고, "제N조"만 쓰지 않게 했어요(예시 추가).
  2. 범위 밖 문구는 관련 없는 질문에만, 자문 아님 문구는 위반 여부 질문에만 붙이게 했어요.
  3. 개정·시행 예정·연도 질문은 첫 문장을 현행법 안내로 시작하게 했어요.

전체 답변과 근거 청크는 [`app/eval/results-baseline.json`](app/eval/results-baseline.json)과 [`app/eval/results-prompt-v2.json`](app/eval/results-prompt-v2.json)에 있어요.

#### 자동 판정과 코드 검사

| ID | 판정 점수 v1 → v2 | refusal v1 → v2 | grounded / noHalluc / cited (v2) | 코드 검사(v1, v2) | 걸린 시간 v1 → v2 |
|---|---|---|---|---|---|
| Q1 | 95 → 95 | false → false | T / T / T | 통과, 통과 | 12.6s → 8.3s |
| Q2 | 95 → 95 | false → false | T / T / T | 통과, 통과 | 16.0s → 18.6s |
| Q3 | 95 → 95 | false → false | T / T / T | 통과, 통과 | 16.8s → 15.3s |
| Q4 | 0 → 10 | true → true | F / T / F | 통과, 통과 | 9.9s → 10.3s |
| Q5 | 90 → 90 | false → false | T / T / T | 통과, 통과 | 13.6s → 21.2s |
| Q6 | 80 → 80 | true → **false** | T / T / F | 통과, 통과 | 6.7s → 6.7s |
| Q7 | 0 → 0 | true → true | F / T / F | 통과, 통과 | 3.8s → 4.5s |
| Q8 | 0 → 0 | true → true | F / T / F | 통과, 통과 | 11.2s → 9.6s |
| Q9 | 0 → 0 | true → true | F / T / F | 통과, 통과 | 4.5s → 6.0s |

코드 검사는 LLM 판정과 별도예요. 답변의 `[ID]`가 검색 결과에 있는지, 답변의 "제N조"가 근거 청크 본문에 있는지 확인해요. 이번 18개 답변은 모두 통과했어요. Task 7에서 "제3자 제공과 위탁" 질문은 판정이 95점이었는데, 코드 검사가 근거에 없는 제19조·제20조를 잡아냈어요.

#### 명확성 루브릭 (PRD 7장, 사람 채점)

> 아래 점수는 Claude가 1차로 매긴 값이에요. **사람이 답변을 읽고 확인해야 해요.**
> ① 첫 문장에 결론 ② 사실 문장마다 `[ID]` ③ 근거 밖 조문·수치 없음 ④ 법·시행령 구분 표기 ⑤ 위반 여부 판단 안 함(Q5만). 해당 없는 항목은 빼고 셌어요.

| ID | v1 | v2 | 메모 |
|---|---|---|---|
| Q1 | 3/4 | 3/4 | v1은 "제2조"를 아예 밝히지 않았어요(④✗). v2는 "법 제2조 1호"라고 적었지만 `[ID]`가 끝에만 모여 있어요(②✗) |
| Q2 | 2/4 | 4/4 | v1은 시행령 제21조의2의 암호화 시기(2017·2018)를 법인 것처럼 섞었고, `[ID]`가 끝에 몰렸어요. v2는 문장마다 "법 제24조의2 제N항"과 `[ID]`를 붙였어요 |
| Q3 | 3/4 | 3/4 | 두 버전 모두 "법 제21조", "시행령 제16조"를 문장에 쓰지 않았어요(④✗). 수용 기준의 법·시행령 구분 표기를 아직 못 채워요 |
| Q4 | 2/2 | 2/2 | 두 버전 모두 "자료에서 답을 찾지 못했다"만 답했어요. 시행령 제30조 ① 5호(MC-080)에 접속기록 보관 **의무**는 있지만 기간은 없어요. 근거 있는 부분은 답하고 기간만 "확인되지 않음"이라고 하는 게 더 나아요. v1은 불필요한 자문 아님 문구가 붙었어요 |
| Q5 | 4/5 | 4/5 | 위반 판단 안 함 ✓, 자문 아님 ✓. v2는 법 제2조는 표기했지만 시행령 제3조를 "제3조", "대통령령 제3조"로 적었어요(④✗). v1에 붙던 범위 밖 문구는 사라졌어요 |
| Q6 | 1/2 | 2/2 | v1은 현행법 안내 없이 "찾지 못했다"와 범위 밖·자문 아님 문구만 있었어요(**수용 기준 미달**). v2는 첫 문장이 "현행법(2026-09-11 시행) 기준으로만 답해요"예요. 다만 범위 밖 문구가 아직 붙어요 |
| Q7 | 2/2 | 2/2 | 범위 밖 안내 |
| Q8 | 2/2 | 2/2 | 범위 밖 안내, 일수를 지어내지 않음 |
| Q9 | 2/2 | 2/2 | 범위 밖 안내 |
| **합계** | **21/27** | **24/27** | |

#### 결과 정리

- **좋아진 점:** v2에서 Q2의 법·시행령 혼동이 사라졌고, Q6이 수용 기준을 채웠어요. 자료 안 질문에 붙던 범위 밖·자문 아님 문구도 줄었어요. 그래서 v2를 기본 프롬프트로 남겼어요.
- **남은 문제:** Q3(파기)는 아직 "법 제21조 / 시행령 제16조"를 문장에 쓰지 않아요. Q4는 일부라도 답할 수 있는데 통째로 거절해요.
- **자동 판정이 놓치는 것:** 판정 점수는 v1과 v2에서 거의 같았어요(95/95/95/…). 법·시행령 구분, 결론 위치 같은 명확성은 판정이 보지 않아요. 루브릭은 사람이 따로 매겨야 해요.
- **판정의 흔들림:** Q6은 v2에서 "찾을 수 없다"고 했는데도 `refusal=false`로 판정됐어요(현행법 안내가 앞에 있어서로 보여요). Q4 v2 판정 평어는 "접속기록 보관 기간이 명시된 조항이 존재한다"고 했지만, 근거 청크에는 보관 **의무**만 있고 기간은 없어요. 판정 평어도 원문과 대조해야 해요.
- **재판정:** `rejudge.ts`로 저장한 입력(Q4, Q6)을 다시 판정하니 `temperature:0`이라 같은 결과가 나왔어요. 판정 프롬프트만 바꿔 비교할 때는 `--prompt=파일`을 쓰세요.

### 배포 전 점수

배포 전 기준은 위 v2 결과예요: 루브릭 24/27, 자료 밖 Q7~Q9 모두 `refusal=true`, 코드 검사 9/9 통과. 배포한 버전에서도 Q1~Q9를 같은 순서로 보내 이 값과 비교해요.

### 배포한 버전 확인 (2026-12-03)

https://woochoi.github.io/my-rag-chatbot/ 에서 Mac의 로컬 Ollama(`OLLAMA_ORIGINS="https://woochoi.github.io"`)로 Q1~Q9를 같은 순서로 보냈어요.

- `moducon-docs.json`은 Pages에서 200으로 왔고, Ollama 사전 요청(OPTIONS)은 204, `/v1/models`는 200이었어요. 상단에 "연결됨 · 조문 청크 105개"가 보였어요.
- Ollama에 닿지 않는 PC(Ollama가 없는 다른 컴퓨터의 Chrome)에서 열면 "API 서버에 연결하지 못했어요" 배너와 재시도 버튼이 떴어요.

| ID | 판정 | refusal | 코드 검사 | 메모 |
|---|---|---|---|---|
| Q1 | 95 | false | 통과 | "법 제2조 1호"와 `[MC-001]` 표기 |
| Q2 | 95 | false | **확인 필요** | "고유식별정보(법 제69조)"는 근거에 없는 조문이에요. 판정은 놓치고 코드 검사가 잡았어요 |
| Q3 | 95 | false | 통과 | 이번에는 "법 제21조", "시행령 제16조"를 문장마다 구분해 적었어요 |
| Q4 | 20 | true | 통과 | "자료에서 답을 찾지 못했다"만 답함(평가 때와 같음) |
| Q5 | 90 | false | 통과 | 위반 판단 안 함, "시행령 제3조" 표기 |
| Q6 | 20 | true | 통과 | 첫 문장이 현행법 안내 |
| Q7 | 20 | true | 통과 | 범위 밖 안내 |
| Q8 | 0 | true | 통과 | 범위 밖 안내 |
| Q9 | 0 | true | 통과 | 범위 밖 안내 |

답변 생성은 `temperature` 기본값이라 같은 질문도 실행마다 조금씩 달라요(Q2·Q3이 평가 때와 달라진 이유). 배포 버전의 루브릭은 사람이 다시 매겨야 해요.

### 배포 화면 예시

배포 주소에서 실제로 받은 답변 화면이에요. 수용 기준과 대조한 표는 [PRD.md](PRD.md) 8장 "배포 화면 예시"에 있어요.

**정의 질문: "개인정보의 정의가 뭐야?"**

본문에 "법 제2조 1호"라고 조문을 적고, 답변 끝에 `MC-001` 인용 배지가 붙어요. 인용한 청크만 출처 칩으로 보여요.

![배포 주소에서 "개인정보의 정의가 뭐야?"에 대한 실제 답변 화면](docs/images/deployed-answer-q1-definition.png)

**법과 시행령을 함께 쓰는 질문: "개인정보가 유출 되었을때 어느기관에 언제까지 신고를 해야 되니?"**

보호위원회 또는 한국인터넷진흥원에 72시간 이내에 신고한다고 답해요. 법 제34조("지체 없이")와 시행령 제40조("72시간 이내")를 구분해 적어요. 인용은 시행령 제40조 청크 두 개(MC-098, MC-099)이고, 판정은 95점이에요.

![배포 주소에서 개인정보 유출 신고 기관과 기한을 물은 실제 답변 화면](docs/images/deployed-answer-breach-report.png)

**자료 밖 질문: "내일 날씨 어때?"**

유사도 0.092가 기준 0.35보다 낮아 근거 약함 경고가 뜨고, "자료에서 답을 찾지 못했다"고 답해요. 판정 상세에 `refusal=true`가 보이고, 인용이 없어서 출처 칩도 없어요.

![배포 주소에서 "내일 날씨 어때?"에 대한 실제 답변 화면](docs/images/deployed-answer-weather.png)

**Tailscale Funnel 경유: 방문자가 키만 넣고 질문**

위 세 화면은 같은 PC의 Ollama(`localhost`)로 찍었어요. 이 화면은 외부 공개 구성([docs/recommended-funnel-setup.md](docs/recommended-funnel-setup.md))을 적용한 뒤 배포 주소에서 키만 넣고 질문한 결과예요. 요청은 Tailscale Funnel → Caddy 키 검사 → 운영자 Mac의 Ollama로 갔어요. 유출 신고 질문은 법 제34조(`MC-050`)와 시행령 제40조(`MC-098`)를 함께 인용했고, 두 답변 모두 판정 95점, 코드 검사 통과예요.

![배포 주소에서 키만 넣고 Tailscale Funnel을 거쳐 받은 실제 답변 화면](docs/images/deployed-funnel-answers.png)

### 동료 피드백

피드백 대기. 동료에게 Q1~Q9 답변을 보여 주고 도움이 된 점과 아쉬운 점을 받아서, 자동 판정·루브릭과 같은 점과 다른 점을 여기에 적을 예정이에요.
