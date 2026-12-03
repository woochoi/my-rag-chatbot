import type { ApiConfig } from "./types.ts";

export const DEFAULT_CONFIG: ApiConfig = {
  baseUrl: "http://localhost:11434/v1",
  apiKey: "ollama",
  chatModel: "gpt-oss:20b",
  embedModel: "embeddinggemma",
};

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
export function loadConfig(storage: MiniStorage | null = browserStorage()): ApiConfig {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const saved = JSON.parse(raw) as Partial<ApiConfig>;
    return {
      baseUrl: saved.baseUrl || DEFAULT_CONFIG.baseUrl,
      apiKey: DEFAULT_CONFIG.apiKey,
      chatModel: saved.chatModel || DEFAULT_CONFIG.chatModel,
      embedModel: saved.embedModel || DEFAULT_CONFIG.embedModel,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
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
