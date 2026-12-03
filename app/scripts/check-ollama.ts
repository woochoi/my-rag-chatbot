// 사용법: node scripts/check-ollama.ts
// 환경 변수: OLLAMA_BASE_URL(기본 http://localhost:11434/v1), CHAT_MODEL, EMBED_MODEL, API_KEY
import { authHeaders, checkConnection, httpErrorMessage, trimBase } from "../src/lib/api.ts";
import type { ApiConfig } from "../src/lib/types.ts";

const cfg: ApiConfig = {
  baseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
  apiKey: process.env.API_KEY ?? "ollama",
  chatModel: process.env.CHAT_MODEL ?? "gpt-oss:20b",
  embedModel: process.env.EMBED_MODEL ?? "embeddinggemma",
};
const EXPECTED_DIM = 768;
let failed = false;
const fail = (msg: string) => { console.error(`✗ ${msg}`); failed = true; };

const conn = await checkConnection(cfg);
if (conn.error) {
  fail(`연결: ${conn.error} — ${httpErrorMessage(conn.error === "network" ? 0 : conn.error === "auth" ? 401 : conn.error === "notfound" ? 404 : 500)}`);
  process.exit(1);
}
console.log(`✓ 연결: ${cfg.baseUrl} (모델 ${conn.models.length}개)`);
if (conn.missing.length) {
  fail(`모델 없음: ${conn.missing.join(", ")} — ollama pull ${conn.missing.join(" / ollama pull ")}`);
  process.exit(1);
}
console.log(`✓ 모델: ${cfg.chatModel}, ${cfg.embedModel}`);

const headers = { ...authHeaders(cfg), "Content-Type": "application/json" };

const er = await fetch(`${trimBase(cfg.baseUrl)}/embeddings`, {
  method: "POST", headers,
  body: JSON.stringify({ model: cfg.embedModel, input: ["task: search result | query: 연결 점검"] }),
});
if (!er.ok) fail(`임베딩: ${httpErrorMessage(er.status)}`);
else {
  const vec = ((await er.json()) as { data: { embedding: number[] }[] }).data[0].embedding;
  const norm = Math.hypot(...vec);
  if (vec.length !== EXPECTED_DIM) fail(`임베딩 차원 불일치: ${vec.length} (기대 ${EXPECTED_DIM})`);
  else if (!vec.every(Number.isFinite)) fail("임베딩에 유한하지 않은 값이 있어요");
  else console.log(`✓ 임베딩: ${vec.length}차원, L2 길이 ${norm.toFixed(4)}`);
}

const t0 = Date.now();
const cr = await fetch(`${trimBase(cfg.baseUrl)}/chat/completions`, {
  method: "POST", headers,
  body: JSON.stringify({
    model: cfg.chatModel,
    messages: [{ role: "user", content: "한 단어로만 답하세요: 연결됐나요?" }],
    stream: false, temperature: 0, reasoning_effort: "low",
  }),
});
if (!cr.ok) fail(`답변 모델: ${httpErrorMessage(cr.status)} ${await cr.text()}`);
else {
  const body = (await cr.json()) as { choices: { message: { content: string }; finish_reason: string }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
  const c = body.choices[0];
  console.log(`✓ 답변 모델: "${c.message.content.trim()}" (finish_reason=${c.finish_reason}, ${((Date.now() - t0) / 1000).toFixed(1)}초, 토큰 ${body.usage?.prompt_tokens}/${body.usage?.completion_tokens})`);
}

process.exit(failed ? 1 : 0);
