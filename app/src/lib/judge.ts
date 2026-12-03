import { authHeaders, httpErrorMessage, trimBase } from "./api.ts";
import type { ApiConfig, ChatMessage, Judge, SearchHit } from "./types.ts";

/** PDF 7장 판정 프롬프트. */
export const JUDGE_PROMPT = `당신은 RAG 챗봇 답변의 평가자입니다. 아래 [질문], [근거자료], [답변]을 읽고 다음 기준으로 JSON만 출력합니다.
grounded: 답변 내용이 근거자료에서 나왔는가 (true 또는 false)
noHalluc: 근거에 없는 사실을 지어내지 않았는가 (true 또는 false)
cited: 답변에 [ID] 표시가 있는가 (true 또는 false)
refusal: 근거자료에 답이 없어 답을 찾을 수 없다고 응답했으면 true, 그 외에는 false
score: grounded, noHalluc, cited를 반영한 0~100 사이 정수
comment: 짧은 한국어 평어
출력 예시:
{"grounded":true,"noHalluc":true,"cited":true,"refusal":false,"score":90,"comment":"근거자료와 일치하고 출처를 표시했습니다."}`;

const JSON_ONLY = "반드시 JSON 객체 하나로만 답하세요.";
const BOOL_FIELDS = ["grounded", "noHalluc", "cited", "refusal"] as const;

export type JudgeInput = { query: string; chunks: { id: string; section: string; text: string }[]; answer: string };

export function buildJudgeMessages(query: string, hits: SearchHit[], answer: string, prompt = JUDGE_PROMPT): ChatMessage[] {
  const sources = hits.map((h) => `[${h.chunk.id} | ${h.chunk.section}] ${h.chunk.text}`).join("\n\n");
  return [
    { role: "system", content: prompt },
    { role: "user", content: `[질문]\n${query}\n\n[근거자료]\n${sources}\n\n[답변]\n${answer}` },
  ];
}

/** 첫 '{'부터 짝이 맞는 '}'까지. 문자열 안의 괄호는 세지 않는다. */
function firstJsonObject(s: string): string | null {
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}

export function parseJudge(content: string, finishReason: string): Judge {
  if (finishReason !== "stop") throw new Error(`판정 오류: ${finishReason}`);
  const raw = firstJsonObject(content);
  if (!raw) throw new Error("판정 오류: 응답에 JSON이 없어요.");
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new Error("판정 오류: JSON을 읽지 못했어요.");
  }
  for (const f of BOOL_FIELDS) if (typeof obj[f] !== "boolean") throw new Error(`판정 오류: ${f}가 true/false가 아니에요.`);
  const score = obj.score;
  if (typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > 100) throw new Error("판정 오류: score가 0~100 정수가 아니에요.");
  if (typeof obj.comment !== "string") throw new Error("판정 오류: comment가 문자열이 아니에요.");
  return {
    grounded: obj.grounded as boolean,
    noHalluc: obj.noHalluc as boolean,
    cited: obj.cited as boolean,
    refusal: obj.refusal as boolean,
    score,
    comment: obj.comment,
  };
}

type Attempt = { reasoning: boolean; jsonFormat: boolean };
const ATTEMPTS: Attempt[] = [
  { reasoning: true, jsonFormat: true },
  { reasoning: false, jsonFormat: true },
  { reasoning: false, jsonFormat: false },
];

/** 답변이 끝난 뒤 같은 서버·모델로 판정한다. 400이면 거부될 만한 옵션을 하나씩 빼고 다시 보낸다. */
export async function judgeAnswer(
  cfg: ApiConfig,
  query: string,
  hits: SearchHit[],
  answer: string,
  prompt = JUDGE_PROMPT,
): Promise<{ judge: Judge; input: JudgeInput }> {
  const input: JudgeInput = { query, chunks: hits.map((h) => ({ id: h.chunk.id, section: h.chunk.section, text: h.chunk.text })), answer };
  const base = buildJudgeMessages(query, hits, answer, prompt);
  let res: Response | null = null;
  for (const a of ATTEMPTS) {
    const messages = a.jsonFormat ? base : [base[0], { ...base[1], content: `${base[1].content}\n\n${JSON_ONLY}` }];
    const body: Record<string, unknown> = { model: cfg.chatModel, messages, stream: false, temperature: 0 };
    if (a.jsonFormat) body.response_format = { type: "json_object" };
    if (a.reasoning) body.reasoning_effort = "low";
    try {
      res = await fetch(`${trimBase(cfg.baseUrl)}/chat/completions`, {
        method: "POST",
        headers: { ...authHeaders(cfg), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error(httpErrorMessage(0));
    }
    if (res.status !== 400) break;
  }
  if (!res!.ok) throw new Error(`판정 요청 실패: ${httpErrorMessage(res!.status)}`);
  const data = (await res!.json()) as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
  const choice = data.choices?.[0];
  if (!choice) throw new Error("판정 오류: choices가 비어 있어요.");
  return { judge: parseJudge(choice.message?.content ?? "", choice.finish_reason ?? "unknown"), input };
}

/** 배지 상세에서 복사한 입력 JSON을 판정용 SearchHit로 되돌린다(검색 순서 유지). url·vector는 판정에 쓰지 않는다. */
export function hitsFromInput(input: JudgeInput): SearchHit[] {
  const bad = () => new Error("입력 JSON 형식이 아니에요: { query, chunks: [{ id, section, text }], answer }가 필요해요.");
  if (typeof input?.query !== "string" || typeof input.answer !== "string" || !Array.isArray(input.chunks)) throw bad();
  return input.chunks.map((c) => {
    if (typeof c?.id !== "string" || typeof c.section !== "string" || typeof c.text !== "string") throw bad();
    return { chunk: { id: c.id, section: c.section, text: c.text, url: "", vector: [] }, score: 0, method: "vector" as const };
  });
}
