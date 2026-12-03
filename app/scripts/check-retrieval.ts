// 사용법: node scripts/check-retrieval.ts [--hybrid] [--threshold=0.55] "질문1" "질문2" ...
// 기본: 벡터 상위 10개(11위가 있으면 포함)의 청크 ID와 코사인. --hybrid: 벡터 10 + BM25 5 결과.
// 환경 변수: OLLAMA_BASE_URL(기본 http://localhost:11434/v1), EMBED_MODEL(기본 embeddinggemma), API_KEY(기본 ollama)
import { readFileSync } from "node:fs";
import { embedTexts, formatQuery } from "../src/lib/embed.ts";
import { DEFAULT_SEARCH, assertStoreCompatible, cosine, hybridSearch } from "../src/lib/search.ts";
import type { ApiConfig, DocStore } from "../src/lib/types.ts";

const args = process.argv.slice(2);
const hybrid = args.includes("--hybrid");
const thresholdArg = args.find((a) => a.startsWith("--threshold="));
const weakThreshold = thresholdArg ? Number(thresholdArg.split("=")[1]) : DEFAULT_SEARCH.weakThreshold;
const questions = args.filter((a) => !a.startsWith("--"));
if (!questions.length) {
  console.error('사용법: node scripts/check-retrieval.ts [--hybrid] [--threshold=0.55] "질문1" "질문2"');
  process.exit(1);
}

const cfg: ApiConfig = {
  baseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
  apiKey: process.env.API_KEY ?? "ollama",
  chatModel: "",
  embedModel: process.env.EMBED_MODEL ?? "embeddinggemma",
};
const store = JSON.parse(readFileSync(new URL("../public/moducon-docs.json", import.meta.url), "utf8")) as DocStore;
assertStoreCompatible(store, cfg.embedModel);

const vectors = await embedTexts(cfg, questions.map(formatQuery));
questions.forEach((q, i) => {
  const r = hybridSearch(vectors[i], q, store, { weakThreshold });
  console.log(`\nQ${i + 1}: ${q}`);
  console.log(`   topCosine=${r.topCosine.toFixed(3)}  weak=${r.weak} (임계값 ${weakThreshold})`);
  if (hybrid) {
    r.hits.forEach((h, j) => console.log(`   ${String(j + 1).padStart(2)}. ${h.chunk.id} | ${h.method.padEnd(6)} | ${h.score.toFixed(3)} | ${h.chunk.section}`));
  } else {
    const ranked = store.chunks.map((c) => ({ c, s: cosine(vectors[i], c.vector) })).sort((a, b) => b.s - a.s).slice(0, 11);
    ranked.forEach((h, j) => console.log(`   ${String(j + 1).padStart(2)}. ${h.c.id} | ${h.s.toFixed(3)} | ${h.c.section}${j === 10 ? "  (11위)" : ""}`));
  }
});
