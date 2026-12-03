// 사용법: node scripts/eval.ts --label=baseline
// eval/questions.json의 Q1~Q9를 같은 순서로, 앱과 같은 코드(임베딩 → 하이브리드 검색 → 프롬프트 → 스트리밍 → 판정)로 보낸다.
// 결과: eval/results-<label>.json, 판정 입력: eval/inputs/<label>-<Q>.json (rejudge.ts에 넘길 수 있음)
// 환경 변수: OLLAMA_BASE_URL(기본 http://localhost:11434/v1), API_KEY(기본 ollama), CHAT_MODEL(기본 gpt-oss:20b), EMBED_MODEL(기본 embeddinggemma)
// 주소·키는 결과 파일에 저장하지 않는다(모델 이름만 기록).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extractCitedIds, findUnsupportedArticles } from "../src/lib/citations.ts";
import { embedTexts, formatQuery } from "../src/lib/embed.ts";
import { judgeAnswer } from "../src/lib/judge.ts";
import { buildMessages } from "../src/lib/prompt.ts";
import { DEFAULT_SEARCH, assertStoreCompatible, hybridSearch } from "../src/lib/search.ts";
import { streamChat } from "../src/lib/stream.ts";
import type { ApiConfig, DocStore } from "../src/lib/types.ts";

type Question = { id: string; group: string; question: string; expect: string };

const label = process.argv.find((a) => a.startsWith("--label="))?.split("=")[1];
if (!label || !/^[\w-]+$/.test(label)) {
  console.error("사용법: node scripts/eval.ts --label=baseline");
  process.exit(1);
}

const cfg: ApiConfig = {
  baseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
  apiKey: process.env.API_KEY ?? "ollama",
  chatModel: process.env.CHAT_MODEL ?? "gpt-oss:20b",
  embedModel: process.env.EMBED_MODEL ?? "embeddinggemma",
};
const evalDir = new URL("../eval/", import.meta.url);
const questions = JSON.parse(readFileSync(new URL("questions.json", evalDir), "utf8")) as Question[];
const store = JSON.parse(readFileSync(new URL("../public/moducon-docs.json", import.meta.url), "utf8")) as DocStore;
assertStoreCompatible(store, cfg.embedModel);
mkdirSync(new URL("inputs/", evalDir), { recursive: true });

const results = [];
for (const q of questions) {
  const t0 = Date.now();
  const [vec] = await embedTexts(cfg, [formatQuery(q.question)]);
  const result = hybridSearch(vec, q.question, store);
  let answer = "";
  let firstToken = 0;
  const { status } = await streamChat(cfg, buildMessages(q.question, result, new Date()), new AbortController().signal, (d) => {
    if (!firstToken) firstToken = Date.now() - t0;
    answer += d;
  });
  const totalMs = Date.now() - t0;
  const retrieved = new Set(result.hits.map((h) => h.chunk.id));
  const cited = extractCitedIds(answer);
  const codeCheck = {
    unknownIds: cited.filter((id) => !retrieved.has(id)),
    unsupportedArticles: findUnsupportedArticles(answer, result.hits.map((h) => h.chunk)),
  };
  let judge = null;
  let judgeError = null;
  try {
    const j = await judgeAnswer(cfg, q.question, result.hits, answer);
    judge = j.judge;
    writeFileSync(new URL(`inputs/${label}-${q.id}.json`, evalDir), JSON.stringify(j.input, null, 2));
  } catch (e) {
    judgeError = e instanceof Error ? e.message : String(e);
  }
  results.push({
    ...q,
    topCosine: Number(result.topCosine.toFixed(3)),
    weak: result.weak,
    hits: result.hits.map((h) => ({ id: h.chunk.id, section: h.chunk.section, method: h.method, score: Number(h.score.toFixed(3)) })),
    status,
    answer,
    cited,
    codeCheck,
    judge,
    judgeError,
    firstTokenMs: firstToken,
    totalMs,
  });
  const j = judge ? `score=${judge.score} refusal=${judge.refusal}` : `판정 실패: ${judgeError}`;
  console.log(`${q.id} ${status} ${(totalMs / 1000).toFixed(1)}s cos=${result.topCosine.toFixed(3)} weak=${result.weak} cited=${cited.length} ${j} code=${JSON.stringify(codeCheck)}`);
}

writeFileSync(
  new URL(`results-${label}.json`, evalDir),
  JSON.stringify({ label, createdAt: new Date().toISOString(), search: DEFAULT_SEARCH, chatModel: cfg.chatModel, embedModel: cfg.embedModel, results }, null, 2),
);
console.log(`저장: eval/results-${label}.json`);
