import { afterEach, describe, expect, test, vi } from "vitest";
import { DOC_PREFIX, EMBED_DIM, QUERY_PREFIX, embedTexts, formatDoc, formatQuery, l2normalize } from "./embed.ts";
import type { ApiConfig, Chunk } from "./types.ts";

const cfg: ApiConfig = { baseUrl: "http://localhost:11434/v1/", apiKey: "ollama", chatModel: "gpt-oss:20b", embedModel: "embeddinggemma" };
const chunk: Chunk = { id: "MC-021", text: "개인정보 보호법 제21조(개인정보의 파기)\n① 본문", url: "https://x/articles/law/21", section: "법 제21조 ①" };
const vec = (n: number, fill = 1) => Array.from({ length: n }, () => fill);

function mockEmbeddings(vectors: number[][], status = 200) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) =>
    new Response(JSON.stringify(status === 200 ? { data: vectors.map((embedding, index) => ({ index, embedding })) } : { error: "x" }), { status }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}
afterEach(() => vi.unstubAllGlobals());

describe("접두어", () => {
  test("formatQuery에 질의 접두어", () => {
    expect(QUERY_PREFIX).toBe("task: search result | query: ");
    expect(formatQuery("개인정보는 언제 파기해?")).toBe("task: search result | query: 개인정보는 언제 파기해?");
  });
  test("formatDoc에 section 제목과 본문", () => {
    expect(DOC_PREFIX).toBe("title: {section} | text: ");
    expect(formatDoc(chunk)).toBe("title: 법 제21조 ① | text: " + chunk.text);
  });
});

describe("l2normalize", () => {
  test("길이 1", () => {
    const v = l2normalize([3, 4]);
    expect(v).toEqual([0.6, 0.8]);
    expect(Math.hypot(...v)).toBeCloseTo(1, 10);
  });
  test("0 벡터면 throw", () => {
    expect(() => l2normalize([0, 0])).toThrow();
  });
});

describe("embedTexts", () => {
  test("POST {baseUrl}/embeddings {model, input}, 정규화된 768차원 반환", async () => {
    const fn = mockEmbeddings([vec(EMBED_DIM, 2), vec(EMBED_DIM, 3)]);
    const out = await embedTexts(cfg, ["a", "b"]);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("http://localhost:11434/v1/embeddings");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ model: "embeddinggemma", input: ["a", "b"] });
    expect(out).toHaveLength(2);
    for (const v of out) {
      expect(v).toHaveLength(768);
      expect(Math.hypot(...v)).toBeCloseTo(1, 6);
    }
  });
  test("응답 순서가 섞여도 index 순서로 반환", async () => {
    const a = vec(EMBED_DIM, 1);
    const b = [...vec(EMBED_DIM - 1, 0), 1];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ index: 1, embedding: b }, { index: 0, embedding: a }] }))));
    const out = await embedTexts(cfg, ["a", "b"]);
    expect(out[1][EMBED_DIM - 1]).toBeCloseTo(1, 6);
  });
  test("차원이 768이 아니면 throw '임베딩 차원 불일치'", async () => {
    mockEmbeddings([vec(384)]);
    await expect(embedTexts(cfg, ["a"])).rejects.toThrow("임베딩 차원 불일치");
  });
  test("NaN이 섞이면 throw", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(`{"data":[{"index":0,"embedding":[${[...vec(767), "null"].join(",")}]}]}`)));
    await expect(embedTexts(cfg, ["a"])).rejects.toThrow();
  });
  test("응답 개수가 입력과 다르면 throw", async () => {
    mockEmbeddings([vec(EMBED_DIM)]);
    await expect(embedTexts(cfg, ["a", "b"])).rejects.toThrow();
  });
  test("HTTP 404면 모델명 확인 안내로 throw", async () => {
    mockEmbeddings([], 404);
    await expect(embedTexts(cfg, ["a"])).rejects.toThrow("모델명");
  });
});

describe("리뷰 #1: 임베딩 네트워크 오류", () => {
  test("fetch TypeError(Ollama 꺼짐·CORS 차단)면 OLLAMA_ORIGINS 안내로 throw", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(embedTexts(cfg, ["q"])).rejects.toThrow(/OLLAMA_ORIGINS/);
  });
});
