import { DOC_PREFIX, EMBED_DIM, QUERY_PREFIX } from "./embed.ts";
import type { DocChunk, DocStore, SearchHit, SearchResult } from "./types.ts";

export const DEFAULT_SEARCH = { vectorK: 10, bm25K: 5, weakThreshold: 0.35 };
const K1 = 1.2;
const B = 0.75;

/** 벡터는 L2 정규화돼 있으므로 내적이 곧 코사인 유사도다. */
export function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const STOPWORDS = new Set([
  "뭐야", "무엇", "무엇인가요", "어디", "어떻게", "어떤", "언제", "누가", "왜", "알려줘", "알려", "주세요", "해야", "하나요", "있어", "있나요",
  "없어", "되나요", "돼", "하는", "있는", "경우", "대한", "관한", "그리고", "또는", "이런", "저런", "그런", "the", "and",
]);
// 긴 조사부터 확인한다.
const JOSA = ["으로", "에서", "에게", "부터", "까지", "은", "는", "이", "가", "을", "를", "에", "의", "와", "과", "로", "도", "만"];

function stripJosa(t: string): string {
  for (const j of JOSA) if (t.endsWith(j) && t.length - j.length >= 2) return t.slice(0, -j.length);
  return t;
}

/** 소문자화 → 글자·숫자 덩어리로 나눔 → 끝 조사 제거 → 한 글자 토큰과 불용어 제거. */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map(stripJosa)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

/** BM25(k1=1.2, b=0.75). 질문 토큰이 본문 토큰의 일부여도 일치로 센다. 청크 본문(text)만 검색한다. */
export function bm25Scores(query: string, chunks: DocChunk[]): number[] {
  const qTokens = [...new Set(tokenize(query))];
  const docs = chunks.map((c) => tokenize(c.text));
  if (!qTokens.length || !docs.length) return chunks.map(() => 0);
  const avgdl = docs.reduce((s, d) => s + d.length, 0) / docs.length;
  const N = docs.length;
  const idf = new Map(
    qTokens.map((q) => {
      const df = docs.filter((d) => d.some((t) => t.includes(q))).length;
      return [q, Math.log((N - df + 0.5) / (df + 0.5) + 1)];
    }),
  );
  return docs.map((d) =>
    qTokens.reduce((score, q) => {
      const tf = d.filter((t) => t.includes(q)).length;
      if (!tf) return score;
      return score + idf.get(q)! * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * d.length) / avgdl)));
    }, 0),
  );
}

const stripLatest = (m: string) => m.replace(/:latest$/, "");

/** 문서 벡터를 만든 설정이 지금 질문 임베딩 설정과 같은지 확인한다. 다르면 검색 결과를 믿을 수 없다. */
export function assertStoreCompatible(store: DocStore, embedModel: string): void {
  const m = store.meta;
  const problems: string[] = [];
  if (stripLatest(m.embedModel) !== stripLatest(embedModel)) problems.push(`모델 ${m.embedModel} ≠ ${embedModel}`);
  if (m.dim !== EMBED_DIM) problems.push(`차원 ${m.dim} ≠ ${EMBED_DIM}`);
  if (m.docPrefix !== DOC_PREFIX || m.queryPrefix !== QUERY_PREFIX) problems.push("접두어가 다름");
  const bad = store.chunks.find((c) => c.vector?.length !== EMBED_DIM);
  if (bad) problems.push(`${bad.id} 벡터 길이 ${bad.vector?.length}`);
  if (problems.length) throw new Error(`moducon-docs.json이 현재 임베딩 설정과 맞지 않아요 (${problems.join(", ")}). 벡터를 다시 만드세요: node scripts/embed-docs.ts`);
}

/** 벡터 상위 vectorK개 + 겹치지 않는 양수 BM25 후보 최대 bm25K개(점수는 그중 최대값으로 나눔). */
export function hybridSearch(
  qVec: number[],
  query: string,
  store: DocStore,
  opts: Partial<typeof DEFAULT_SEARCH> = {},
): SearchResult {
  const { vectorK, bm25K, weakThreshold } = { ...DEFAULT_SEARCH, ...opts };
  const byVector = store.chunks
    .map((chunk) => ({ chunk, score: cosine(qVec, chunk.vector) }))
    .sort((a, b) => b.score - a.score);
  const vectorHits: SearchHit[] = byVector.slice(0, vectorK).map((h) => ({ ...h, method: "vector" }));
  const taken = new Set(vectorHits.map((h) => h.chunk.id));

  const bm = bm25Scores(query, store.chunks);
  const candidates = store.chunks
    .map((chunk, i) => ({ chunk, score: bm[i] }))
    .filter((h) => h.score > 0 && !taken.has(h.chunk.id))
    .sort((a, b) => b.score - a.score)
    .slice(0, bm25K);
  const max = Math.max(...candidates.map((h) => h.score), 0);
  const bmHits: SearchHit[] = candidates.map((h) => ({ chunk: h.chunk, score: h.score / max, method: "bm25" }));

  const topCosine = byVector[0]?.score ?? 0;
  return { hits: [...vectorHits, ...bmHits], topCosine, weak: topCosine < weakThreshold };
}
