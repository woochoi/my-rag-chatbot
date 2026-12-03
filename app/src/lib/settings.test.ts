import { describe, expect, test } from "vitest";
import { DEFAULT_CONFIG, LOCAL_BASE_URL, defaultsFor, isRemoteDefault, loadConfig, resetToDefaults, saveConfig } from "./settings.ts";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    dump: () => Object.fromEntries(data),
  };
}

describe("settings", () => {
  test("저장값이 없으면 기본값 (Ollama, gpt-oss:20b, embeddinggemma)", () => {
    expect(loadConfig(memoryStorage())).toEqual(DEFAULT_CONFIG);
    expect(DEFAULT_CONFIG).toEqual({ baseUrl: "http://localhost:11434/v1", apiKey: "ollama", chatModel: "gpt-oss:20b", embedModel: "embeddinggemma" });
  });
  test("주소와 두 모델명만 저장하고 키는 저장하지 않음", () => {
    const s = memoryStorage();
    saveConfig({ baseUrl: "http://x/v1", apiKey: "secret-key", chatModel: "m1", embedModel: "e1" }, s);
    expect(JSON.stringify(s.dump())).not.toContain("secret-key");
    expect(loadConfig(s)).toEqual({ baseUrl: "http://x/v1", apiKey: DEFAULT_CONFIG.apiKey, chatModel: "m1", embedModel: "e1" });
  });
  test("저장값이 깨졌거나 storage가 없으면 기본값", () => {
    expect(loadConfig(memoryStorage({ "rag-settings": "{깨짐" }))).toEqual(DEFAULT_CONFIG);
    expect(loadConfig(null)).toEqual(DEFAULT_CONFIG);
  });
  test("빌드 변수가 없으면 로컬 Ollama 기본값", () => {
    expect(defaultsFor(undefined)).toEqual({ baseUrl: LOCAL_BASE_URL, apiKey: "ollama", chatModel: "gpt-oss:20b", embedModel: "embeddinggemma" });
    expect(defaultsFor("  ")).toEqual(defaultsFor(undefined));
    expect(isRemoteDefault(defaultsFor(undefined))).toBe(false);
  });
  test("빌드 변수(VITE_DEFAULT_BASE_URL)가 있으면 그 주소를 기본값으로, 키는 빈 칸", () => {
    const d = defaultsFor(" https://macbookpro.tail5f680e.ts.net/v1 ");
    expect(d).toEqual({ baseUrl: "https://macbookpro.tail5f680e.ts.net/v1", apiKey: "", chatModel: "gpt-oss:20b", embedModel: "embeddinggemma" });
    expect(isRemoteDefault(d)).toBe(true);
  });
  test("저장값이 없으면 넘겨받은 기본값을 쓰고, 키는 항상 기본값(빈 칸)에서 시작", () => {
    const remote = defaultsFor("https://r.ts.net/v1");
    expect(loadConfig(memoryStorage(), remote)).toEqual(remote);
    const s = memoryStorage();
    saveConfig({ ...remote, apiKey: "visitor-key" }, s);
    expect(loadConfig(s, remote)).toEqual(remote);
  });
  test("기본값으로 되돌리기: 주소·모델은 기본값, 입력한 키는 유지", () => {
    const remote = defaultsFor("https://r.ts.net/v1");
    const stale = { baseUrl: LOCAL_BASE_URL, apiKey: "typed-key", chatModel: "x", embedModel: "y" };
    expect(resetToDefaults(stale, remote)).toEqual({ ...remote, apiKey: "typed-key" });
  });
  test("storage가 예외를 던져도 저장이 앱을 멈추지 않음", () => {
    const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(loadConfig(throwing)).toEqual(DEFAULT_CONFIG);
    expect(() => saveConfig(DEFAULT_CONFIG, throwing)).not.toThrow();
  });
});
