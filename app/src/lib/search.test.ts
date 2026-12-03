import { describe, expect, test } from "vitest";
import { DOC_PREFIX, QUERY_PREFIX } from "./embed.ts";
import { DEFAULT_SEARCH, assertStoreCompatible, bm25Scores, cosine, hybridSearch, tokenize } from "./search.ts";
import type { DocChunk, DocStore } from "./types.ts";

const chunk = (id: string, text: string, vector: number[]): DocChunk => ({ id, text, vector, url: `https://x/${id}`, section: `법 ${id}` });
const unit = (v: number[]) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

// 3차원 가짜 저장소. 질문 벡터 q=[1,0,0]과의 코사인은 A>B>C>D>E 순.
const q = [1, 0, 0];
const chunks = [
  chunk("A", "개인정보의 파기 방법은 복구할 수 없도록 한다", unit([1, 0.1, 0])),
  chunk("B", "개인정보의 수집 이용 동의", unit([1, 0.5, 0])),
  chunk("C", "정보주체의 열람 요구", unit([1, 1, 0])),
  chunk("D", "업무위탁 시 문서로 한다", unit([0.5, 1, 1])),
  chunk("E", "주민등록번호는 처리할 수 없다", unit([0, 1, 1])),
  chunk("F", "제3자 제공은 정보주체의 동의를 받아야 한다", unit([0, 0, 1])),
];
const meta: DocStore["meta"] = { embedModel: "embeddinggemma", dim: 3, docPrefix: DOC_PREFIX, queryPrefix: QUERY_PREFIX, createdAt: "" };
const store: DocStore = { meta, chunks };

describe("cosine", () => {
  test("정규화된 벡터의 내적", () => {
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine(unit([1, 1]), unit([1, 1]))).toBeCloseTo(1, 10);
  });
});

describe("tokenize", () => {
  test("한 글자 토큰과 불용어 제거, 끝의 조사 제거", () => {
    const t = tokenize("모두콘 은 어디 서 열려? 개인정보는 어떻게 파기해?");
    expect(t).not.toContain("은");
    expect(t).not.toContain("서");
    expect(t).not.toContain("어떻게");
    expect(t).toContain("개인정보");
    expect(t).toContain("모두콘");
  });
  test("숫자가 섞인 낱말은 그대로", () => {
    expect(tokenize("제3자 제공")).toEqual(["제3자", "제공"]);
  });
});

describe("bm25Scores", () => {
  test("질문 토큰이 본문 토큰 일부와 일치해도 점수 > 0", () => {
    const s = bm25Scores("주민등록번호", chunks);
    expect(s[4]).toBeGreaterThan(0);
    expect(s.filter((x) => x > 0)).toHaveLength(1);
  });
  test("청크 ID는 검색하지 않음", () => {
    expect(bm25Scores("A", chunks).every((s) => s === 0)).toBe(true);
  });
  test("드문 낱말이 흔한 낱말보다 점수가 큼", () => {
    const s = bm25Scores("정보주체 열람", chunks);
    expect(s[2]).toBeGreaterThan(s[5]); // C는 정보주체+열람, F는 정보주체만
  });
});

describe("hybridSearch", () => {
  test("벡터 상위 vectorK개는 method 'vector', 코사인 내림차순", () => {
    const r = hybridSearch(q, "없는낱말", store, { vectorK: 3, bm25K: 2 });
    expect(r.hits.map((h) => [h.chunk.id, h.method])).toEqual([["A", "vector"], ["B", "vector"], ["C", "vector"]]);
    expect(r.hits[0].score).toBeGreaterThan(r.hits[1].score);
  });
  test("BM25는 벡터 결과와 겹치지 않는 양수 후보만 최대 bm25K개, 최고 점수는 1", () => {
    const r = hybridSearch(q, "제3자 제공 주민등록번호 파기", store, { vectorK: 3, bm25K: 2 });
    const bm = r.hits.filter((h) => h.method === "bm25");
    expect(bm.map((h) => h.chunk.id).sort()).toEqual(["E", "F"]); // A(파기)는 이미 벡터 결과
    expect(Math.max(...bm.map((h) => h.score))).toBe(1);
    expect(new Set(r.hits.map((h) => h.chunk.id)).size).toBe(r.hits.length);
  });
  test("기본값은 벡터 10, BM25 5", () => {
    const many: DocStore = { meta, chunks: Array.from({ length: 20 }, (_, i) => chunk(`X${i}`, `조문 ${i} 열람`, unit([1, i, 0]))) };
    const r = hybridSearch(q, "열람", many);
    expect(r.hits.filter((h) => h.method === "vector")).toHaveLength(10);
    expect(r.hits.filter((h) => h.method === "bm25")).toHaveLength(5);
  });
  test("topCosine이 임계값보다 낮으면 weak", () => {
    const far = unit([0, 0, 1]); // F와 1, A와 0
    const near = hybridSearch(far, "", store, { weakThreshold: 0.55 });
    expect(near.weak).toBe(false);
    const r1 = hybridSearch(unit([0.54, Math.sqrt(1 - 0.54 ** 2), 0]), "", { meta, chunks: [chunk("Z", "가나", [1, 0, 0])] }, { weakThreshold: 0.55 });
    expect(r1.topCosine).toBeCloseTo(0.54, 6);
    expect(r1.weak).toBe(true);
    const r2 = hybridSearch([0.55, Math.sqrt(1 - 0.55 ** 2), 0], "", { meta, chunks: [chunk("Z", "가나", [1, 0, 0])] }, { weakThreshold: 0.55 });
    expect(r2.weak).toBe(false);
  });
});

describe("assertStoreCompatible", () => {
  const real: DocStore = { meta: { ...meta, dim: 768 }, chunks: [chunk("A", "가나", new Array(768).fill(0))] };
  test("모델·차원·접두어가 맞으면 통과 (:latest 태그 무시)", () => {
    expect(() => assertStoreCompatible(real, "embeddinggemma:latest")).not.toThrow();
  });
  test("모델이 다르면 '벡터를 다시 만드세요'", () => {
    expect(() => assertStoreCompatible(real, "bge-m3")).toThrow("벡터를 다시 만드세요");
  });
  test("dim이 768이 아니거나 벡터 길이가 다르면 throw", () => {
    expect(() => assertStoreCompatible({ ...real, meta: { ...real.meta, dim: 384 } }, "embeddinggemma")).toThrow("벡터를 다시 만드세요");
    expect(() => assertStoreCompatible({ ...real, chunks: [chunk("A", "가나", [1, 0])] }, "embeddinggemma")).toThrow("벡터를 다시 만드세요");
  });
  test("질문 접두어가 다르면 throw", () => {
    expect(() => assertStoreCompatible({ ...real, meta: { ...real.meta, queryPrefix: "query: " } }, "embeddinggemma")).toThrow("벡터를 다시 만드세요");
  });
});

describe("DEFAULT_SEARCH", () => {
  // Task 8 측정: 자료 안 0.399~0.627, 자료 밖 0.092~0.311. README 참고.
  test("weakThreshold는 Q1~Q9로 다시 맞춘 0.35", () => {
    expect(DEFAULT_SEARCH.weakThreshold).toBe(0.35);
  });
});
