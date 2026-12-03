import { describe, expect, test } from "vitest";
import { DEFAULT_CONFIG, loadConfig, saveConfig } from "./settings.ts";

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
  test("storage가 예외를 던져도 저장이 앱을 멈추지 않음", () => {
    const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(loadConfig(throwing)).toEqual(DEFAULT_CONFIG);
    expect(() => saveConfig(DEFAULT_CONFIG, throwing)).not.toThrow();
  });
});
