# 추천 구성: Tailscale Funnel + Caddy 토큰 검사

> 상태: **2026-12-03에 이 Mac에 실제로 구성했어요.** 아래 명령과 설정은 실제로 쓴 값이에요.
>
> | 항목 | 값 |
> |---|---|
> | Funnel 주소 | `https://macbookpro.tail5f680e.ts.net` (앱 기본 주소는 끝에 `/v1`) |
> | Mac 쪽 파일 | `~/ollama-proxy/` (`Caddyfile`, `run.sh`, `token`), `~/Library/LaunchAgents/com.woochoi.ollama-proxy.plist` |
> | 저장소 변수 | `DEFAULT_BASE_URL` = `https://macbookpro.tail5f680e.ts.net/v1` |
> | 확인 결과 | 공개 DNS로 Funnel에 접속해서 키 없음·틀린 키 401(CORS 헤더 포함), 맞는 키 200, 사전 요청 204, 답변 스트리밍 정상. 재부팅 뒤 자동 시작은 아직 확인 전 |

## 목표

- **방문자**: https://woochoi.github.io/my-rag-chatbot/ 을 열고, API 서버 설정에 **키만** 넣으면 바로 써요. 설치할 것이 없어요.
- **나**: 처음 한 번만 설정해요. 그 뒤로는 Mac을 켜 두고 키를 전달하기만 하면 돼요. 재부팅해도 모두 자동으로 다시 켜져요.
- 배포는 지금처럼 GitHub Pages예요. Vercel 같은 서버나 DB는 필요 없어요.

다른 방법(Cloudflare 빠른 터널, Tailscale Serve, Vercel)과의 비교는 [remote-access-tunnel.md](remote-access-tunnel.md)에 있어요.

## 왜 이 방법인가요?

| 후보 | 방문자 | 나 | 판단 |
|---|---|---|---|
| Cloudflare 빠른 터널 | 주소 + 키 입력 | 실행할 때마다 주소가 바뀌어 매번 다시 알려야 해요 | 내가 불편해요 |
| Tailscale Serve | Tailscale 앱 설치 + 초대 수락 | 편해요 | 방문자 설정이 많아요 |
| **Tailscale Funnel + Caddy** | **키만 입력** | **한 번 설정하면 끝** | **추천** |
| Vercel로 옮기기 | 입력 없음 | 코드 수정, 요청 수 제한, 배포 이전 | "입력 0"이 꼭 필요할 때 |

핵심은 **Funnel 주소가 고정**된다는 점이에요. 주소가 바뀌지 않으니 앱의 기본 주소로 넣어 둘 수 있고, 방문자는 주소를 몰라도 돼요. 이 주소는 비밀이 아니에요. 막는 일은 토큰이 해요.

## 연결 구성

```mermaid
flowchart TB
  subgraph NET["인터넷"]
    direction LR
    visitor["방문자 브라우저<br/>(PC·휴대폰, 설치 없음)"]
    pages["GitHub Pages<br/>woochoi.github.io/my-rag-chatbot<br/>앱 + moducon-docs.json<br/>기본 주소 = Funnel 주소"]
    funnel["Tailscale Funnel<br/>https://내Mac.tailnet.ts.net<br/>(고정 주소, HTTPS)"]
  end

  subgraph MAC["내 Mac (켜 둠)"]
    direction TB
    ts["tailscaled<br/>Funnel 443 → localhost:8080"]
    caddy["Caddy :8080 (127.0.0.1)<br/>① OPTIONS는 통과<br/>② Bearer 토큰 검사<br/>③ Host를 localhost:11434로 바꿈"]
    ollama["Ollama :11434<br/>embeddinggemma · gpt-oss:20b<br/>OLLAMA_ORIGINS에 woochoi.github.io 허용"]
    ts --> caddy -->|"토큰이 맞을 때만"| ollama
  end

  visitor -->|"① 페이지·자료 받기"| pages
  visitor -->|"② 임베딩·답변·판정 요청<br/>Authorization: Bearer 키"| funnel
  funnel -->|"암호화 연결"| ts
```

- 페이지와 검색 자료(`moducon-docs.json`)는 GitHub Pages에서 받아요.
- 모델 요청은 방문자 브라우저가 Funnel 주소로 직접 보내요. GitHub Pages는 요청을 중계하지 않아요.
- 내 Mac에는 들어오는 포트를 열지 않아요. tailscaled가 Tailscale 쪽으로 먼저 연결해 두고, 그 연결로 요청을 받아요.
- Caddy는 `127.0.0.1`에서만 들어요. 같은 Wi-Fi의 다른 기기도 바로 접근할 수 없어요.

## 요청 하나가 처리되는 순서

```mermaid
sequenceDiagram
  autonumber
  participant B as 방문자 브라우저
  participant F as Tailscale Funnel
  participant C as Caddy :8080
  participant O as Ollama :11434

  Note over B: 키만 입력, 주소는 기본값
  B->>F: OPTIONS /v1/embeddings (사전 요청, 키 없음)
  F->>C: 전달
  C->>O: 그대로 통과 (Host: localhost:11434)
  O-->>B: 204 + CORS 허용 (Origin이 woochoi.github.io)

  B->>F: POST /v1/embeddings (Authorization: Bearer 키)
  F->>C: 전달
  alt 키가 맞음
    C->>O: 전달 (Host: localhost:11434)
    O-->>B: 질문 벡터
    B->>B: 브라우저에서 하이브리드 검색
    B->>F: POST /v1/chat/completions (stream:true, Bearer 키)
    F->>C: 전달
    C->>O: 전달
    O-->>B: 답변 스트리밍
    B->>F: POST /v1/chat/completions (판정, stream:false)
    F->>C: 전달
    C->>O: 전달
    O-->>B: 판정 JSON
  else 키가 틀림
    C-->>B: 401 + CORS 헤더
    Note over B: "인증 오류(401)예요" 안내
  end
```

401 응답에도 CORS 헤더(`Access-Control-Allow-Origin`)를 붙여야 해요. 헤더가 없으면 브라우저가 응답을 가려서, 앱이 "인증 오류(401)" 대신 "API 서버에 연결하지 못했어요"를 보여 줘요.

## 재부팅 후 자동 시작

```mermaid
flowchart LR
  boot["Mac 켜짐 · 로그인"]
  boot --> la1["LaunchAgent<br/>com.woochoi.ollama-origins<br/>(이미 있음)"]
  la1 --> ol["OLLAMA_ORIGINS 설정<br/>→ Ollama 실행"]
  boot --> la2["LaunchAgent<br/>com.woochoi.ollama-proxy<br/>(새로 추가)"]
  la2 --> cd["Caddy 실행<br/>run.sh가 토큰 파일을 읽음"]
  boot --> tsd["Tailscale 앱<br/>(로그인 항목)"]
  tsd --> fn["Funnel 설정 복원<br/>(funnel --bg로 저장해 둔 값)"]
  ol & cd & fn --> ready["외부에서 사용 가능"]
```

## 방문자가 할 일

1. https://woochoi.github.io/my-rag-chatbot/ 을 열어요.
2. **API 서버 설정**의 키 칸에 받은 키를 넣어요. 주소와 모델은 이미 채워져 있어요.
3. 상단에 "연결됨 · gpt-oss:20b · embeddinggemma · 조문 청크 105개"가 보이면 질문해요.

| 화면 | 원인 | 할 일 |
|---|---|---|
| "인증 오류(401)예요" | 키가 틀렸거나, 새로고침해서 키가 지워짐 | 키를 다시 넣어요 |
| "API 서버에 연결하지 못했어요" | 운영자의 Mac이 꺼졌거나 잠듦 | 운영자에게 알려요 |
| 답변이 늦게 시작됨 | 다른 사람의 답변을 만드는 중이거나, 첫 요청이라 모델을 올리는 중 | 기다려요 |

## 내가 할 일

### 처음 한 번

1. **Tailscale 가입과 준비**
   - **가입은 나(운영자)만 해요.** 방문자는 가입할 필요가 없어요. Funnel 주소는 인터넷에 공개돼서 Tailscale 없이 접속해요.
   - **무료 개인 플랜(Personal)**으로 충분해요. Funnel도 무료 플랜에서 쓸 수 있어요.
   - Tailscale은 비밀번호를 따로 만들지 않아요. Mac에 Tailscale 앱을 설치하고 **Google, GitHub, Microsoft, Apple 계정으로 로그인**하면 가입이 돼요. 이때 내 tailnet이 생기고 이 Mac이 첫 기기로 등록돼요.
   - 앱 설정에서 로그인할 때 실행되게 둬요.
   - 관리 화면에서 켤 것:
     - **MagicDNS**: 기본으로 켜져 있어요.
     - **HTTPS 인증서**: DNS 설정 화면에서 켜요.
     - **Funnel 허용**: 처음 `tailscale funnel`을 실행하면 켜는 링크를 알려 줘요. 정책 파일에 직접 추가해도 돼요.

2. **이름 정하기 (Funnel을 켜기 전에)**
   - Funnel 주소 `https://<기기 이름>.<tailnet 이름>.ts.net`에는 두 이름이 그대로 공개돼요.
   - **기기 이름**: Mac 이름이 `woochoi-macbook-pro`처럼 개인 이름이 들어간 경우가 많아요. 관리 화면의 기기 목록에서 `rag`처럼 중립적인 이름으로 바꿔요. 이 Mac은 `macbookpro`로 등록돼서 그대로 썼어요.
   - **tailnet 이름**: 기본은 `tail1a2b3c.ts.net` 같은 무작위 이름이에요. 관리 화면에서 제안하는 후보 중 하나로 바꿀 수도 있어요.
   - 주소가 앱 기본값(`VITE_DEFAULT_BASE_URL`)에 들어가면 나중에 바꾸기 번거로우니 먼저 정해요.
   - 정한 주소를 확인해요: `https://<기기 이름>.<tailnet 이름>.ts.net`

3. **Caddy 설치**

   ```bash
   brew install caddy
   ```

4. **토큰 만들기**

   ```bash
   openssl rand -hex 24
   ```

   화면에 출력하지 않고 바로 파일에 저장해요. 저장소·README·코드에는 넣지 않아요(CLAUDE.md 규칙).

   ```bash
   mkdir -p ~/ollama-proxy && chmod 700 ~/ollama-proxy
   (umask 077; openssl rand -hex 24 > ~/ollama-proxy/token)
   ```

   방문자에게 줄 때는 `cat ~/ollama-proxy/token`으로 꺼내요.

5. **Caddy 설정**: 저장소 밖 `~/ollama-proxy/Caddyfile`에 둬요.

   ```caddyfile
   {
   	admin off
   	auto_https off
   }

   http://:8080 {
   	bind 127.0.0.1

   	# 브라우저 사전 요청에는 키가 실리지 않는다. Ollama가 OLLAMA_ORIGINS로 CORS를 판단한다.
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
   			flush_interval -1
   		}
   	}

   	# 키가 없거나 틀림. 배포 주소와 로컬 개발 주소에만 CORS 헤더를 붙인다.
   	@okorigin header_regexp Origin ^(https://woochoi\.github\.io|http://(localhost|127\.0\.0\.1)(:[0-9]+)?)$
   	handle {
   		header @okorigin Access-Control-Allow-Origin {http.request.header.Origin}
   		header @okorigin Vary Origin
   		respond "unauthorized" 401
   	}
   }
   ```

   - `header_up Host localhost:11434`가 꼭 있어야 해요. 시험해 보니 Ollama는 외부 도메인 `Host`로 온 요청에 **403**을 돌려줬어요.
   - `flush_interval -1`은 답변 스트리밍을 모아 두지 않고 바로 넘기게 해요.
   - 401 응답에 CORS 헤더가 없으면 브라우저가 응답을 가려서, 앱이 "인증 오류(401)" 대신 "연결하지 못했어요"를 보여 줘요.

6. **Caddy 자동 시작**: 토큰을 plist에 넣지 않으려고 실행 스크립트를 하나 둬요.
   - `~/ollama-proxy/run.sh` (권한 700): 토큰 파일을 읽어 `OLLAMA_PROXY_TOKEN` 환경 변수로 넘기고 `caddy run --config ~/ollama-proxy/Caddyfile`을 실행해요.
   - `~/Library/LaunchAgents/com.woochoi.ollama-proxy.plist`: `/bin/sh ~/ollama-proxy/run.sh`를 `RunAtLoad`, `KeepAlive`로 실행해요. 기록은 `/tmp/ollama-proxy.log`예요.
   - `brew services`는 환경 변수를 넘기기 불편해서 LaunchAgent를 직접 써요.

   ```bash
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.woochoi.ollama-proxy.plist
   launchctl kickstart -k gui/$(id -u)/com.woochoi.ollama-proxy
   ```

   위 두 줄은 각각 처음 등록할 때, 설정이나 토큰을 바꾼 뒤 다시 시작할 때 써요.

7. **Funnel 켜기** (한 번 켜 두면 재부팅 뒤에도 유지돼요)

   ```bash
   tailscale funnel --bg 8080
   tailscale funnel status
   ```

   Mac 앱만 설치했다면 `tailscale` 명령 대신 `/Applications/Tailscale.app/Contents/MacOS/Tailscale`을 써요. 처음 실행하면 "Funnel is not enabled on your tailnet"과 켜는 링크가 나와요. 링크에서 켜면 HTTPS 인증서도 함께 준비돼요.

8. **잠자기 막기**: 시스템 설정 → 배터리 → 옵션에서 "전원 어댑터 사용 시 디스플레이가 꺼져 있을 때 자동으로 잠자기 방지"를 켜요. 전원은 연결해 둬요.

9. **Ollama**: 지금 LaunchAgent(`com.woochoi.ollama-origins`)가 `OLLAMA_ORIGINS`를 설정하고 Ollama를 실행해요. 바꿀 것이 없어요.

10. **확인**
    - 키 없이 요청하면 401이 와야 해요.

      ```bash
      curl -i https://macbookpro.tail5f680e.ts.net/v1/models
      ```

      같은 Mac에서 시험하면 tailnet 안쪽 경로로 갈 수 있어요. 바깥 경로로 확인하려면 공개 DNS 주소로 접속해요.

      ```bash
      curl -i --resolve "macbookpro.tail5f680e.ts.net:443:$(dig +short @1.1.1.1 macbookpro.tail5f680e.ts.net | tail -1)" https://macbookpro.tail5f680e.ts.net/v1/models
      ```

    - 배포 주소에서 키를 넣고 질문해 봐요.
    - Mac을 재부팅한 뒤 다시 확인해요.

### 앱 코드 변경 (반영함)

| 바꾼 곳 | 내용 |
|---|---|
| `app/src/lib/settings.ts` | `defaultsFor(VITE_DEFAULT_BASE_URL)`: 값이 있으면 그 주소를 기본값으로 쓰고 키 칸은 비워 둬요. 없으면 `http://localhost:11434/v1`과 키 `ollama`. `resetToDefaults`는 "기본값으로" 버튼용이에요 |
| `app/src/components/SettingsPanel.tsx` | 배포 빌드에서는 키 칸 이름이 "키 (운영자에게 받은 키)"이고 안내 문구가 보여요. 예전에 저장된 주소를 되돌리는 **기본값으로** 버튼을 추가했어요 |
| `app/src/lib/api.ts` | 401 안내: "키가 없거나 틀렸어요. API 서버 설정의 키 칸에 운영자에게 받은 키를 넣으세요." |
| `.github/workflows/deploy.yml` | 빌드 단계에 `VITE_DEFAULT_BASE_URL: ${{ vars.DEFAULT_BASE_URL }}`. 저장소 변수(Variables)라 비밀 값이 아니에요 |
| README, CLAUDE.md | 배포 주소 사용법을 "키만 입력"으로 고쳤어요 |

개발할 때(`npm run dev`)는 변수가 없으니 지금처럼 `localhost`를 써요. Funnel 주소를 바꾸면 저장소 변수만 고치고 다시 배포하면 돼요.

### 그 뒤로

- Mac을 켜 두고, 키를 카톡·DM처럼 따로 전달해요. 공개 게시판에는 올리지 않아요.
- 키가 새어 나갔다고 생각되면 `~/ollama-proxy/token`을 새로 만들고 `launchctl kickstart -k gui/$(id -u)/com.woochoi.ollama-proxy`로 Caddy를 다시 시작해요. 그리고 새 키를 다시 전달해요.
- 잠시 닫으려면 `tailscale funnel --https=443 off`, 다시 열려면 `tailscale funnel --bg 8080`.

## 알아 둘 점

- **키는 새로고침하면 다시 넣어야 해요.** CLAUDE.md 규칙상 키를 브라우저에 저장하지 않아요. 이것까지 없애려면 규칙을 바꿔 `sessionStorage`(탭을 닫으면 지워짐)에 두는 방법이 있어요. 결정이 필요해요.
- **이전에 방문한 사람은 예전 주소가 남아 있을 수 있어요.** 앱은 주소를 `localStorage`에 기억해서, 예전에 `localhost`로 저장한 방문자는 새 기본값이 아니라 그 값을 써요. 설정의 **기본값으로** 버튼을 누르면 돼요.
- **Funnel 주소는 페이지 소스에 보여요.** 그래서 낯선 요청이 올 수 있지만, 토큰이 없으면 401로 막혀요.
- **한 번에 한 명씩 처리해요.** 24GB Mac에서는 답변과 판정에 수십 초가 걸려요. 여러 명이 동시에 쓰면 차례를 기다려요.
- **질문이 Tailscale과 내 Mac을 거쳐요.** README에도 이 점을 적어 두었어요.
- 방문자 입력까지 **없애려면** 키를 숨길 서버가 필요해요. [remote-access-tunnel.md](remote-access-tunnel.md)의 "참고: Vercel로 옮기면"을 보세요.
