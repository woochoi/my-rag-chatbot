// 사용법: node scripts/embed-docs.ts
// public/chunks.json을 Ollama embeddinggemma로 임베딩해 public/moducon-docs.json(DocStore)에 쓴다.
// 환경 변수: OLLAMA_BASE_URL(기본 http://localhost:11434/v1), EMBED_MODEL(기본 embeddinggemma), API_KEY(기본 ollama)
import { readFileSync, writeFileSync } from "node:fs";
import { validateChunks } from "../src/lib/chunks.ts";
import { DOC_PREFIX, EMBED_DIM, QUERY_PREFIX, embedTexts, formatDoc } from "../src/lib/embed.ts";
import type { ApiConfig, DocStore } from "../src/lib/types.ts";

const BATCH = 16;
const cfg: ApiConfig = {
  baseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
  apiKey: process.env.API_KEY ?? "ollama",
  chatModel: "",
  embedModel: process.env.EMBED_MODEL ?? "embeddinggemma",
};

const chunksPath = new URL("../public/chunks.json", import.meta.url);
const outPath = new URL("../public/moducon-docs.json", import.meta.url);

const { chunks, errors } = validateChunks(JSON.parse(readFileSync(chunksPath, "utf8")));
if (errors.length) {
  console.error(`✗ chunks.json 검증 오류 ${errors.length}개\n${errors.join("\n")}`);
  process.exit(1);
}

const t0 = Date.now();
const vectors: number[][] = [];
for (let i = 0; i < chunks.length; i += BATCH) {
  vectors.push(...(await embedTexts(cfg, chunks.slice(i, i + BATCH).map(formatDoc))));
  process.stdout.write(`\r  임베딩 ${vectors.length}/${chunks.length}`);
}
process.stdout.write("\n");

const store: DocStore = {
  meta: { embedModel: cfg.embedModel, dim: EMBED_DIM, docPrefix: DOC_PREFIX, queryPrefix: QUERY_PREFIX, createdAt: new Date().toISOString() },
  chunks: chunks.map((c, i) => ({ ...c, vector: vectors[i] })),
};
writeFileSync(outPath, JSON.stringify(store) + "\n");

const norms = vectors.map((v) => Math.hypot(...v));
const minN = Math.min(...norms);
const maxN = Math.max(...norms);
const allFinite = vectors.every((v) => v.length === EMBED_DIM && v.every(Number.isFinite));
console.log(`✓ ${chunks.length}개 청크, ${EMBED_DIM}차원, L2 길이 ${minN.toFixed(4)}~${maxN.toFixed(4)}, 모두 유한값: ${allFinite} (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
console.log(`  모델: ${cfg.embedModel}, 저장: public/moducon-docs.json`);
if (!allFinite || minN < 0.999 || maxN > 1.001) process.exit(1);
