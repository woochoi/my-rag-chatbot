import type { ApiConfig } from "./types.ts";

export const LOCAL_BASE_URL = "http://localhost:11434/v1";

/**
 * 기본 설정. 빌드 변수 VITE_DEFAULT_BASE_URL(배포용 공개 주소, 예: Tailscale Funnel)이 있으면 그 주소를 쓰고
 * 키 칸은 비워 둔다(방문자가 운영자에게 받은 키를 넣는다). 없으면 로컬 Ollama와 아무 키(`ollama`).
 */
export function defaultsFor(envBaseUrl: string | undefined): ApiConfig {
  const remote = envBaseUrl?.trim();
  return {
    baseUrl: remote || LOCAL_BASE_URL,
    apiKey: remote ? "" : "ollama",
    chatModel: "gpt-oss:20b",
    embedModel: "embeddinggemma",
  };
}

/** 배포 기본 주소(원격)를 쓰는 빌드인지. 키 칸 안내 문구를 고르는 데 쓴다. */
export function isRemoteDefault(defaults: ApiConfig): boolean {
  return defaults.baseUrl !== LOCAL_BASE_URL;
}

/** 설정 패널의 "기본값으로" 버튼. 예전에 저장된 주소(예: localhost)를 배포 기본값으로 되돌리되, 입력한 키는 지우지 않는다. */
export function resetToDefaults(draft: ApiConfig, defaults: ApiConfig): ApiConfig {
  return { ...defaults, apiKey: draft.apiKey };
}

// Node 스크립트(eval.ts 등)에서는 import.meta.env가 없다.
const env = (import.meta as { env?: Record<string, string | undefined> }).env;
export const DEFAULT_CONFIG: ApiConfig = defaultsFor(env?.VITE_DEFAULT_BASE_URL);

const STORAGE_KEY = "rag-settings";
type MiniStorage = Pick<Storage, "getItem" | "setItem">;

const browserStorage = (): MiniStorage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** 주소와 모델명만 불러온다. 키는 저장하지 않으므로 항상 기본값에서 시작한다. */
export function loadConfig(storage: MiniStorage | null = browserStorage(), defaults: ApiConfig = DEFAULT_CONFIG): ApiConfig {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return { ...defaults };
    const saved = JSON.parse(raw) as Partial<ApiConfig>;
    return {
      baseUrl: saved.baseUrl || defaults.baseUrl,
      apiKey: defaults.apiKey,
      chatModel: saved.chatModel || defaults.chatModel,
      embedModel: saved.embedModel || defaults.embedModel,
    };
  } catch {
    return { ...defaults };
  }
}

/** 키는 저장하지 않는다(PRD·CLAUDE.md 규칙). */
export function saveConfig(cfg: ApiConfig, storage: MiniStorage | null = browserStorage()): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify({ baseUrl: cfg.baseUrl, chatModel: cfg.chatModel, embedModel: cfg.embedModel }));
  } catch {
    // 저장이 막힌 환경(시크릿 창 등)에서도 앱은 계속 동작한다.
  }
}
