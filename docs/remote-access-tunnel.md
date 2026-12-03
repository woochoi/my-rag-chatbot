# 방법 B: 내 Mac의 Ollama를 인터넷에 열기

> 상태: **안내 문서예요. 아직 구성하지 않았어요.** 아래 설정 예시는 실제로 돌려 보지 않았으니, 처음 구성할 때 확인하면서 고쳐 주세요.

지금 구조(방법 A)에서는 방문자마다 자기 컴퓨터에 Ollama와 모델이 있어야 해요. 방법 B는 **내 Mac의 Ollama를 인터넷에 열어서**, 방문자가 설치 없이 주소와 키만 입력해서 쓰게 하는 방식이에요. 몇 명이 짧게 쓰는 시연·발표에 맞아요.

## 세 가지 방법 비교

| 방법 | 방문자가 할 일 | 내가 할 일 | 맞는 경우 |
|---|---|---|---|
| A. 방문자 PC의 Ollama (지금 구조) | Ollama 설치, 모델 두 개(약 14GB) 받기, `OLLAMA_ORIGINS` 설정 | 없음 | 직접 설치할 수 있는 개발자·스터디원 |
| **B. 내 Mac의 Ollama를 인터넷에 열기** | 주소와 키만 입력 | 터널, 인증, 시연하는 동안 Mac 켜 두기 | 몇 명이 짧게 쓸 때 (시연, 발표) |
| C. 클라우드 서버나 API | 없음 | 서버 비용, 키를 숨길 중계 서버 | 불특정 다수가 계속 쓸 때 |

## 동작 방식

```mermaid
flowchart LR
  v["방문자 브라우저<br/>woochoi.github.io/my-rag-chatbot"]
  cf["Cloudflare Tunnel<br/>https://xxx.trycloudflare.com"]
  subgraph mac["내 Mac"]
    caddy["Caddy 프록시 :8080<br/>키 검사"]
    ol["Ollama :11434<br/>embeddinggemma · gpt-oss:20b"]
  end
  v -->|"Authorization: Bearer 키"| cf --> caddy -->|"키가 맞을 때만"| ol
```

1. 방문자 브라우저가 GitHub Pages에서 앱을 받아요.
2. 앱이 질문을 터널 주소(`https://xxx.trycloudflare.com/v1`)로 보내요.
3. Cloudflare Tunnel이 요청을 내 Mac으로 넘겨요.
4. Caddy 프록시가 키를 검사해요.
5. 키가 맞으면 Ollama(`localhost:11434`)에 넘겨요.

**앱 코드는 바꾸지 않아도 돼요.** 앱은 이미 키 칸의 값을 `Authorization: Bearer <키>`로 보내고, 주소가 ngrok이면 `ngrok-skip-browser-warning` 헤더도 붙여요.

## 세 가지가 모두 필요한 이유

| 항목 | 하는 일 | 없으면 |
|---|---|---|
| 터널 | 내 Mac의 Ollama에 인터넷 주소를 붙여요 | 동작하지 않아요. 방문자의 `localhost`는 그 사람 PC예요 |
| 인증 | 허락한 사람만 쓰게 해요 | 주소를 알게 된 누구나 내 Mac의 `gpt-oss:20b`를 공짜로 써요 |
| Mac 켜 두기 | Mac이 서버 역할을 해요 | Mac이 꺼지거나 잠들면 "API 서버에 연결하지 못했어요"가 떠요 |

인증은 **Ollama 앞단**에서 해야 해요.

- Ollama는 키를 검사하지 않아요. 지금 키를 아무 값(`ollama`)으로 둬도 되는 이유예요.
- `OLLAMA_ORIGINS`는 사람을 막지 못해요. 브라우저가 응답을 페이지에 넘겨줄지만 정할 뿐, `curl`이나 스크립트는 터널 주소로 바로 요청할 수 있어요.

## 내가 할 일

### 처음 한 번

1. **도구 설치**

   ```bash
   brew install cloudflared caddy
   ```

   빠른 터널(`trycloudflare.com`)은 Cloudflare 계정 없이 쓸 수 있어요.

2. **키(토큰) 만들기**

   ```bash
   openssl rand -hex 24
   ```

   이 값을 방문자에게 줄 키로 써요. 저장소·README·코드에는 넣지 않고, 실행할 때 환경 변수(`OLLAMA_PROXY_TOKEN`)로만 Caddy에 넘겨요.

3. **Caddy 프록시 설정**: 저장소 밖(예: `~/ollama-proxy/Caddyfile`)에 둬요. 꼭 지켜야 할 점은 세 가지예요.
   - 사전 요청(`OPTIONS`)은 키 없이 통과시켜요. 브라우저는 사전 요청에 키를 싣지 않아서, 이걸 막으면 연결 자체가 안 돼요.
   - 키가 틀린 요청에 401을 돌려줄 때 CORS 헤더(`Access-Control-Allow-Origin`)를 붙여요. 헤더가 없으면 브라우저가 응답을 가려서, 앱이 "인증 오류(401)" 대신 "연결하지 못했어요"를 보여 줘요.
   - Ollama로 넘길 때 `Host`를 `localhost:11434`로 바꿔요. Ollama는 외부 도메인 이름으로 들어온 요청을 거부해요.

   예시(검증 전):

   ```caddyfile
   :8080 {
   	bind 127.0.0.1

   	@preflight method OPTIONS
   	handle @preflight {
   		reverse_proxy localhost:11434 {
   			header_up Host localhost:11434
   		}
   	}

   	@authorized header Authorization "Bearer {$OLLAMA_PROXY_TOKEN}"
   	handle @authorized {
   		reverse_proxy localhost:11434 {
   			header_up Host localhost:11434
   		}
   	}

   	handle {
   		header Access-Control-Allow-Origin "https://woochoi.github.io"
   		respond 401
   	}
   }
   ```

4. **`OLLAMA_ORIGINS` 확인**: `https://woochoi.github.io`가 들어 있어야 해요. 이 Mac에서는 LaunchAgent(`com.woochoi.ollama-origins`)가 로그인할 때 설정해요.

   ```bash
   launchctl getenv OLLAMA_ORIGINS
   ```

### 시연할 때마다

5. **Mac 준비**: 전원을 연결하고 잠자기를 막아요. 다른 큰 모델은 띄우지 않아요(메모리 24GB).

   ```bash
   caffeinate -dis
   ```

6. **프록시 실행** (다른 터미널 탭)

   ```bash
   OLLAMA_PROXY_TOKEN=<만든 키> caddy run --config ~/ollama-proxy/Caddyfile
   ```

7. **터널 실행** (또 다른 터미널 탭)

   ```bash
   cloudflared tunnel --url http://localhost:8080
   ```

   출력에 `https://<무작위>.trycloudflare.com` 주소가 나와요. 빠른 터널은 **실행할 때마다 주소가 바뀌어요.** 고정 주소가 필요하면 Cloudflare 계정과 도메인으로 이름 있는 터널을 만들거나, ngrok 무료 고정 도메인을 써요.

8. **직접 확인**: 방문자에게 보내기 전에 내가 먼저 배포 주소에서 터널 주소와 키로 질문해 봐요. 틀린 키로 401 안내가 뜨는지도 확인해요.

9. **방문자에게 전달**: 주소(`.../v1`까지)와 키를 카톡·DM처럼 **따로** 보내요. 공개 게시판에는 올리지 않아요.

### 끝나면

10. 터널과 Caddy를 `Ctrl+C`로 끄고, `caffeinate`도 멈춰요.
11. 다음 시연 때는 키를 새로 만들어요.

## 방문자가 할 일

1. https://woochoi.github.io/my-rag-chatbot/ 을 열어요. PC든 휴대폰이든 브라우저면 돼요.
2. **API 서버 설정**에 받은 값을 넣어요.
   - 주소: `https://xxx.trycloudflare.com/v1` (`/v1`까지)
   - 키: 받은 키
   - 모델 이름(`gpt-oss:20b`, `embeddinggemma`)은 기본값 그대로 둬요.
3. 상단에 "연결됨 · gpt-oss:20b · embeddinggemma · 조문 청크 105개"가 보이면 질문해요.

**설치는 필요 없어요.** Ollama, 모델, `OLLAMA_ORIGINS` 모두 방문자가 할 일이 아니에요.

키는 브라우저에 저장되지 않아요. 새로고침하면 키를 다시 넣어야 해요(주소는 기억돼요).

| 화면 | 원인 | 할 일 |
|---|---|---|
| "인증 오류(401)예요" | 키가 틀림 | 받은 키를 다시 확인해요 |
| "API 서버에 연결하지 못했어요" | 내 Mac이 꺼졌거나 터널이 닫힘 | 운영자에게 알려요 |
| 답변이 늦게 시작됨 | 다른 사람의 답변을 만드는 중이거나 첫 요청이라 모델을 올리는 중 | 기다려요 |

## 한계와 주의할 점

- **한 번에 한 명씩 처리해요.** 24GB Mac에서는 답변 하나와 판정에 수십 초가 걸려요. 여러 명이 동시에 쓰면 차례를 기다려요.
- **질문이 Cloudflare와 내 Mac을 거쳐요.** 방법 A는 질문이 방문자 PC 밖으로 나가지 않지만, B에서는 그렇지 않아요. README의 "질문과 답변은 외부 서버로 나가지 않아요"는 방법 A에만 맞는 설명이니, 방문자에게 이 점을 알려 주세요.
- **빠른 터널은 시연·테스트용이에요.** 가동 시간을 보장하지 않아요.
- **키는 번들에 넣지 않아요.** 페이지 소스는 누구나 볼 수 있어서, 키를 넣으면 모두에게 공개돼요(CLAUDE.md 규칙).
- 계속 공개 서비스로 운영하려면 방법 C(클라우드 서버나 API, 키를 숨길 중계 서버)가 맞아요. 다만 CLAUDE.md에서 확정한 로컬 Ollama 구성이 바뀌어요.
