# my-rag-chatbot

공개 자료로 답하고 출처와 자동 판정을 보여 주는 RAG 안내 챗봇이에요. 강의 PDF(`/Users/woochoi/1_AI_AGENT_03/0_LMS/04_프롬프트 엔지니어링/05_RAG 가이드 챗봇을 만들고 배포 평가하기.pdf`)를 바탕으로 하되, **모델 구성은 PDF와 달라요.** PDF와 이 문서가 충돌하면 **이 문서를 따르세요.**

- 구현 계획: `docs/superpowers/plans/2026-12-03-rag-chatbot-ollama.md`
- 진행 기록(ledger): `.superpowers/sdd/2026-12-03-rag-chatbot-ollama/progress.md` (Git에는 올리지 않아요)

## 확정된 구성

| 역할 | 사용하는 것 |
|---|---|
| 앱 개발 | Claude Code (실제 Claude) |
| 문서와 질문 임베딩 | Ollama `embeddinggemma` (768차원). OpenAI 호환 `POST {baseUrl}/embeddings` |
| 답변 생성(스트리밍)과 판정 | Ollama `gpt-oss:20b`. `POST {baseUrl}/chat/completions` |
| API 주소와 키 | `http://localhost:11434/v1`, 키는 아무 값(`ollama`) |
| 외부 공개 (배포 주소) | 이 Mac의 Ollama를 Tailscale Funnel(`https://macbookpro.tail5f680e.ts.net/v1`) → Caddy(127.0.0.1:8080, Bearer 토큰 검사) → Ollama로 공개해요. 배포 빌드의 기본 주소는 저장소 변수 `DEFAULT_BASE_URL` → `VITE_DEFAULT_BASE_URL`, 이때 키 칸은 비워 두고 방문자가 운영자에게 받은 키를 넣어요. 토큰은 `~/ollama-proxy/token`에만 둬요. 자세한 내용은 `docs/recommended-funnel-setup.md` |
| Ollama 컨텍스트 길이 | 16k (16384) |

- **Qwen 계열 모델은 쓰지 않아요.**
- 실행 환경: Apple M5 Pro, 메모리 24GB, Node 24. 큰 로컬 모델 두 개를 동시에 올리지 않아요.

## PDF에서 더 이상 따르지 않는 내용

| PDF 내용 | 대신 이렇게 해요 |
|---|---|
| Colab vLLM 서버, ngrok 터널, 기본 모델 `cyankiwi/Qwen3.5-4B-AWQ-4bit`, 키 `local` | 로컬 Ollama, `gpt-oss:20b`, 키 `ollama` |
| 브라우저 ONNX 임베딩 전체: `onnx-community/embeddinggemma-300m-ONNX`, `model_no_gather_q4.onnx`, GatherBlockQuantized, Transformers.js `AutoTokenizer`, ORT WASM/WebGPU, mean pooling, 캐시(`cache.put`)와 약 200MB 다운로드 진행률 | Ollama `/embeddings`가 임베딩해요. 문서는 `title: {section} \| text: {본문}`, 질문은 `task: search result \| query: {질문}` 접두어를 붙이고, 받은 벡터는 L2 정규화해요 |
| `embed-docs-browser-path.mjs`, `check-retrieval.mjs` | `app/scripts/embed-docs.ts`, `app/scripts/check-retrieval.ts` (`node scripts/x.ts`로 실행) |
| `question-vector.json`, `window.questionVector` 복사, `check-retrieval --compare` 0.99 비교, WASM과 WebGPU 벡터 비교 | 하지 않아요. 문서와 질문이 같은 Ollama 엔드포인트를 쓰니 필요 없어요. 대신 `moducon-docs.json`의 `meta.embedModel`과 `dim`이 현재 설정과 다르면 검색을 막아요 |
| 판정이 비면 `chat_template_kwargs: {"enable_thinking": false}` (Qwen 전용) | `reasoning_effort: "low"`. 400 오류가 나면 이 옵션을 빼고 다시 보내요 |
| 모든 요청에 `ngrok-skip-browser-warning: 1` 헤더 | 주소가 ngrok일 때만 붙여요. Ollama CORS가 이 헤더를 거부할 수 있어요 |
| 벡터 1위 코사인 임계값 0.55 고정 | Task 8에서 Q1~Q9로 다시 재서 0.35로 정했어요(자료 안 0.399~0.627, 자료 밖 0.092~0.311). README 평가 절 참고 |
| "Colab은 모든 출처를 허용" | 배포 주소에서 쓰려면 Mac에 `OLLAMA_ORIGINS="https://<계정>.github.io"` 설정이 필요해요. `localhost` 출처는 기본으로 허용돼요 |
| Ollama가 꺼져도 검색과 출처 칩은 동작 | 검색에도 Ollama가 필요해요. Ollama가 꺼지면 연결 실패 배너와 재시도 버튼을 보여 줘요 |
| `/models`의 다른 모델로 답변 비교, Gemini 비교 | 하지 않아요. 모델은 `gpt-oss:20b` 하나라 판정 프롬프트만 바꿔서 비교해요 |
| 청크 11~15개, 원문을 직접 모아 청크 작성 | 자료는 study-class DB를 읽기 전용으로 내보내요. 개인정보 보호법 현행 핵심 조문 15개와, 거기에 연결된 시행령 조문 19개예요. 답변에서는 "법 제N조"와 "시행령 제N조"를 반드시 구분해요. **항 단위로 나눠서** 청크 수는 15개를 넘어요(정확한 수는 나눈 뒤 확정). 자세한 규칙은 `PRD.md` 4~5장을 따라요 |
| 스트림에서는 `delta.content`만 처리 | 같아요. 추가로 gpt-oss의 `delta.reasoning`은 무시하고, 생각하는 동안 delta가 없어도 요청을 끊지 않아요 |

## PDF에서 그대로 따르는 내용

- PRD 작성(여덟 질문, 목표·비목표·수용 기준, `[결정 필요]` 표시)
- 청크 규칙: `id`(`MC-001` 형식, 바꾸지 않음), `text`(120자 이상, 한 주제), `url`(로그인 없이 열리는 공개 원문), `section`. 파일은 `app/public/chunks.json`과 `app/public/moducon-docs.json`이에요
- 하이브리드 검색: 벡터 상위 10개에, 겹치지 않는 양수 점수 BM25 후보를 최대 5개 더해요. BM25는 본문만 검색하고, 점수는 그중 최대값으로 나눠요
- 프롬프트: `[ID | section] 본문` 형식, `[ID]` 인용, `url`은 프롬프트에 넣지 않음, KST 시각
- 스트리밍 처리: `[DONE]`, error 프레임, 중지(AbortController), 끊김 표시, 부분 답변 유지. HTTP 401/404/429/5xx 안내
- 판정: 여섯 필드(`grounded`, `noHalluc`, `cited`, `refusal`, `score`, `comment`), `stream:false`, `response_format: json_object`, `temperature:0`, `finish_reason` 검사, 판정이 실패해도 답변 유지
- 평가: Q1~Q9 고정, 변수는 하나씩 바꾸기, README 기록, 동료 피드백, `rejudge`
- 배포: Vite `base`, GitHub Actions에서 Pages 배포, 키는 번들·README에 넣지 않음

## 규칙

- API 키, `DATABASE_URL` 같은 비밀 값은 코드·번들·README·Git에 넣지 않아요.
- 원본 자료가 PostgreSQL에 있다면 읽기 전용으로 `chunks.json`을 내보내는 데만 써요. RAG용 DB를 따로 두지 않아요.
- 테스트: `app/`에서 `npm test` (Vitest), 타입 검사는 `npx tsc -b`예요.
