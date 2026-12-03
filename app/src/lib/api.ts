import type { ApiConfig } from "./types.ts";

export type ConnectionError = "network" | "auth" | "notfound" | "server" | "badresponse";
export type ConnectionResult = { ok: boolean; models: string[]; missing: string[]; error?: ConnectionError };

export const trimBase = (baseUrl: string) => baseUrl.replace(/\/+$/, "");

/** ngrok 헤더는 ngrok 터널에만 붙인다. Ollama CORS는 허용 목록에 없는 헤더를 거부할 수 있다. */
export function authHeaders(cfg: ApiConfig): Record<string, string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${cfg.apiKey}` };
  if (/ngrok/i.test(cfg.baseUrl)) headers["ngrok-skip-browser-warning"] = "1";
  return headers;
}

/** status 0 = 네트워크 오류(서버 꺼짐 또는 CORS 차단). */
export function httpErrorMessage(status: number): string {
  if (status === 0) return "서버에 연결하지 못했어요. Ollama가 실행 중인지, 배포 주소라면 OLLAMA_ORIGINS에 이 사이트가 들어 있는지 확인하세요.";
  if (status === 401) return "인증 오류(401)예요. 키가 없거나 틀렸어요. API 서버 설정의 키 칸에 운영자에게 받은 키를 넣으세요.";
  if (status === 404) return "찾을 수 없어요(404). 주소의 /v1 경로와 모델명을 확인하세요.";
  if (status === 429) return "요청이 너무 많아요(429). 잠시 후 다시 시도하세요.";
  if (status >= 500) return `서버 오류(${status})예요. 잠시 후 다시 시도하세요.`;
  return `요청이 실패했어요(HTTP ${status}).`;
}

const stripLatest = (id: string) => id.replace(/:latest$/, "");

export async function checkConnection(cfg: ApiConfig): Promise<ConnectionResult> {
  let res: Response;
  try {
    res = await fetch(`${trimBase(cfg.baseUrl)}/models`, { headers: authHeaders(cfg) });
  } catch {
    return { ok: false, models: [], missing: [], error: "network" };
  }
  if (!res.ok) {
    const error: ConnectionError = res.status === 401 || res.status === 403 ? "auth" : res.status === 404 ? "notfound" : "server";
    return { ok: false, models: [], missing: [], error };
  }
  // 주소를 잘못 넣으면(예: Vite 개발 서버, 터널 안내 페이지) 200이어도 HTML이 온다. 확인 중에서 멈추지 않게 한다.
  let body: { data?: unknown };
  try {
    body = (await res.json()) as { data?: unknown };
  } catch {
    return { ok: false, models: [], missing: [], error: "badresponse" };
  }
  if (!Array.isArray(body?.data)) return { ok: false, models: [], missing: [], error: "badresponse" };
  const models = (body.data as { id: string }[]).map((m) => m.id);
  const have = new Set(models.map(stripLatest));
  const missing = [cfg.chatModel, cfg.embedModel].filter((m) => !have.has(stripLatest(m)));
  return { ok: missing.length === 0, models, missing };
}

/** 배너 문구. badresponse는 HTTP 상태가 아니라 응답 형식 문제다. */
export function connectionErrorMessage(kind: ConnectionError): string {
  if (kind === "badresponse") return "응답이 Ollama API 형식이 아니에요. 주소가 Ollama의 /v1 경로(예: http://localhost:11434/v1)인지 확인하세요.";
  const status: Record<Exclude<ConnectionError, "badresponse">, number> = { network: 0, auth: 401, notfound: 404, server: 500 };
  return httpErrorMessage(status[kind]);
}
