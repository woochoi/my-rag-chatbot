import { afterEach, describe, expect, test, vi } from "vitest";
import { authHeaders, checkConnection, connectionErrorMessage, httpErrorMessage } from "./api.ts";
import type { ApiConfig } from "./types.ts";

const cfg: ApiConfig = {
  baseUrl: "http://localhost:11434/v1",
  apiKey: "ollama",
  chatModel: "gpt-oss:20b",
  embedModel: "embeddinggemma",
};

function mockFetch(impl: () => Promise<Response>) {
  const fn = vi.fn(impl);
  vi.stubGlobal("fetch", fn);
  return fn;
}
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

afterEach(() => vi.unstubAllGlobals());

describe("checkConnection", () => {
  test("두 모델이 있으면 ok", async () => {
    const fn = mockFetch(() => json({ data: [{ id: "gpt-oss:20b" }, { id: "embeddinggemma:latest" }] }));
    expect(await checkConnection(cfg)).toEqual({
      ok: true,
      models: ["gpt-oss:20b", "embeddinggemma:latest"],
      missing: [],
    });
    expect(fn).toHaveBeenCalledWith("http://localhost:11434/v1/models", expect.objectContaining({ headers: authHeaders(cfg) }));
  });

  test("embeddinggemma가 없으면 missing에 이름", async () => {
    mockFetch(() => json({ data: [{ id: "gpt-oss:20b" }] }));
    const r = await checkConnection(cfg);
    expect(r.missing).toEqual(["embeddinggemma"]);
    expect(r.ok).toBe(false);
  });

  test("주소 끝의 / 는 무시", async () => {
    const fn = mockFetch(() => json({ data: [] }));
    await checkConnection({ ...cfg, baseUrl: "http://localhost:11434/v1/" });
    expect(fn).toHaveBeenCalledWith("http://localhost:11434/v1/models", expect.anything());
  });

  test("fetch TypeError면 network (Ollama 꺼짐 또는 CORS)", async () => {
    mockFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    const r = await checkConnection(cfg);
    expect(r.ok).toBe(false);
    expect(r.error).toBe("network");
  });

  test("401이면 auth", async () => {
    mockFetch(() => json({ error: "unauthorized" }, 401));
    expect((await checkConnection(cfg)).error).toBe("auth");
  });

  test("404면 notfound, 500이면 server", async () => {
    mockFetch(() => json({}, 404));
    expect((await checkConnection(cfg)).error).toBe("notfound");
    mockFetch(() => json({}, 500));
    expect((await checkConnection(cfg)).error).toBe("server");
  });
});

describe("httpErrorMessage", () => {
  test("429는 '잠시 후'를 포함", () => {
    expect(httpErrorMessage(429)).toContain("잠시 후");
  });
  test("401은 키 확인, 404는 경로·모델명 확인", () => {
    expect(httpErrorMessage(401)).toContain("키");
    expect(httpErrorMessage(401)).toContain("API 서버 설정");
    expect(httpErrorMessage(404)).toContain("모델명");
  });
  test("network 안내는 OLLAMA_ORIGINS를 언급", () => {
    expect(httpErrorMessage(0)).toContain("OLLAMA_ORIGINS");
  });
});

describe("authHeaders", () => {
  test("Ollama 주소에는 Bearer 키만 (ngrok 헤더는 Ollama CORS에서 거부될 수 있음)", () => {
    expect(authHeaders(cfg)).toEqual({ Authorization: "Bearer ollama" });
  });
  test("ngrok 주소에는 ngrok-skip-browser-warning 추가", () => {
    expect(authHeaders({ ...cfg, baseUrl: "https://abc.ngrok-free.app/v1" })).toEqual({
      Authorization: "Bearer ollama",
      "ngrok-skip-browser-warning": "1",
    });
  });
});

describe("리뷰 #6: /models가 JSON이 아닌 200을 돌려줄 때", () => {
  test("HTML(예: 주소를 Vite 개발 서버로 잘못 넣음)이면 badresponse, 멈추지 않음", async () => {
    mockFetch(() => Promise.resolve(new Response("<!doctype html><html></html>", { status: 200, headers: { "Content-Type": "text/html" } })));
    const r = await checkConnection(cfg);
    expect(r).toMatchObject({ ok: false, error: "badresponse" });
  });
  test("JSON이지만 data 배열이 없으면 badresponse", async () => {
    mockFetch(() => json({ hello: "world" }));
    expect((await checkConnection(cfg)).error).toBe("badresponse");
  });
  test("connectionErrorMessage: 종류별 안내, badresponse는 /v1 주소 확인", () => {
    expect(connectionErrorMessage("network")).toContain("OLLAMA_ORIGINS");
    expect(connectionErrorMessage("notfound")).toContain("404");
    expect(connectionErrorMessage("badresponse")).toContain("/v1");
  });
});
