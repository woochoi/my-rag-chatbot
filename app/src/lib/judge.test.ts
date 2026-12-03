import { afterEach, describe, expect, test, vi } from "vitest";
import { buildJudgeMessages, hitsFromInput, judgeAnswer, parseJudge } from "./judge.ts";
import type { ApiConfig, SearchHit } from "./types.ts";

const cfg: ApiConfig = { baseUrl: "http://localhost:11434/v1", apiKey: "ollama", chatModel: "gpt-oss:20b", embedModel: "embeddinggemma" };
const hit = (id: string, section: string, text: string): SearchHit => ({
  chunk: { id, section, text, url: "https://x", vector: [] },
  score: 0.6,
  method: "vector",
});
const hits = [hit("MC-021", "법 제21조 ①", "개인정보 보호법 제21조(개인정보의 파기) ① 지체 없이 파기"), hit("MC-060", "시행령 제16조 ①", "시행령 본문")];
const ok = { grounded: true, noHalluc: true, cited: true, refusal: false, score: 90, comment: "근거와 맞아요." };

afterEach(() => vi.unstubAllGlobals());

describe("parseJudge", () => {
  test("여섯 필드가 맞으면 Judge 반환", () => {
    expect(parseJudge(JSON.stringify(ok), "stop")).toEqual(ok);
  });
  test("score가 0~100 정수가 아니면 throw", () => {
    expect(() => parseJudge(JSON.stringify({ ...ok, score: 101 }), "stop")).toThrow(/score/);
    expect(() => parseJudge(JSON.stringify({ ...ok, score: 85.5 }), "stop")).toThrow(/score/);
    expect(() => parseJudge(JSON.stringify({ ...ok, score: "90" }), "stop")).toThrow(/score/);
  });
  test("불리언 필드가 빠지거나 문자열이면 throw", () => {
    expect(() => parseJudge(JSON.stringify({ ...ok, refusal: "false" }), "stop")).toThrow(/refusal/);
    const { cited: _drop, ...rest } = ok;
    expect(() => parseJudge(JSON.stringify(rest), "stop")).toThrow(/cited/);
  });
  test("finish_reason이 'length'면 throw '판정 오류: length'", () => {
    expect(() => parseJudge(JSON.stringify(ok), "length")).toThrow("판정 오류: length");
  });
  test("JSON 앞뒤에 텍스트가 섞이면 첫 {...}만 추출", () => {
    const mixed = `판정입니다:\n${JSON.stringify({ ...ok, comment: "괄호 } 포함" })}\n끝 {"x":1}`;
    expect(parseJudge(mixed, "stop")).toEqual({ ...ok, comment: "괄호 } 포함" });
  });
  test("JSON이 없으면 throw", () => {
    expect(() => parseJudge("", "stop")).toThrow(/JSON/);
  });
});

describe("buildJudgeMessages", () => {
  test("PDF 판정 프롬프트, 근거는 검색 순서대로 [ID | section] 본문, url은 넣지 않음", () => {
    const [sys, user] = buildJudgeMessages("파기 방법은?", hits, "지체 없이 파기 [MC-021]");
    expect(sys.role).toBe("system");
    expect(sys.content).toContain("당신은 RAG 챗봇 답변의 평가자입니다");
    for (const f of ["grounded", "noHalluc", "cited", "refusal", "score", "comment"]) expect(sys.content).toContain(f);
    expect(user.content).toContain("[질문]\n파기 방법은?");
    expect(user.content.indexOf("[MC-021 | 법 제21조 ①]")).toBeLessThan(user.content.indexOf("[MC-060 | 시행령 제16조 ①]"));
    expect(user.content).toContain("[답변]\n지체 없이 파기 [MC-021]");
    expect(user.content).not.toContain("https://x");
  });
});

function jsonResponse(body: object, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
const completion = (content: string, finish_reason = "stop") => jsonResponse({ choices: [{ message: { content }, finish_reason }] });

describe("judgeAnswer", () => {
  test("본문에 stream:false, temperature:0, response_format json_object, reasoning_effort 'low'", async () => {
    const fetchMock = vi.fn().mockResolvedValue(completion(JSON.stringify(ok)));
    vi.stubGlobal("fetch", fetchMock);
    const { judge, input } = await judgeAnswer(cfg, "파기 방법은?", hits, "답 [MC-021]");
    expect(judge).toEqual(ok);
    expect(input).toEqual({
      query: "파기 방법은?",
      chunks: [
        { id: "MC-021", section: "법 제21조 ①", text: hits[0].chunk.text },
        { id: "MC-060", section: "시행령 제16조 ①", text: "시행령 본문" },
      ],
      answer: "답 [MC-021]",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ model: "gpt-oss:20b", stream: false, temperature: 0, response_format: { type: "json_object" }, reasoning_effort: "low" });
  });

  test("400이면 reasoning_effort를 빼고 재시도하고, 다시 400이면 response_format도 빼고 '반드시 JSON 객체 하나로만 답하세요'를 덧붙여 재시도", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "bad reasoning_effort" } }, 400))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "bad response_format" } }, 400))
      .mockResolvedValueOnce(completion(JSON.stringify(ok)));
    vi.stubGlobal("fetch", fetchMock);
    await judgeAnswer(cfg, "q", hits, "a");
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));
    expect(bodies[0]).toHaveProperty("reasoning_effort");
    expect(bodies[1]).not.toHaveProperty("reasoning_effort");
    expect(bodies[1]).toHaveProperty("response_format");
    expect(bodies[2]).not.toHaveProperty("reasoning_effort");
    expect(bodies[2]).not.toHaveProperty("response_format");
    expect(bodies[2].messages.at(-1).content).toContain("반드시 JSON 객체 하나로만 답하세요");
    expect(bodies[1].messages.at(-1).content).not.toContain("반드시 JSON 객체 하나로만 답하세요");
  });

  test("400이 아닌 HTTP 오류는 재시도하지 않고 안내 문구로 throw", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    vi.stubGlobal("fetch", fetchMock);
    await expect(judgeAnswer(cfg, "q", hits, "a")).rejects.toThrow(/404/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("finish_reason length는 판정 오류", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(completion("{", "length")));
    await expect(judgeAnswer(cfg, "q", hits, "a")).rejects.toThrow("판정 오류: length");
  });
});

describe("판정 프롬프트 바꾸기 (rejudge 비교용)", () => {
  test("buildJudgeMessages에 prompt를 주면 system 메시지만 바뀜", () => {
    const [sys, user] = buildJudgeMessages("q", hits, "a", "새 판정 기준");
    expect(sys.content).toBe("새 판정 기준");
    expect(user.content).toContain("[질문]\nq");
  });
  test("judgeAnswer도 prompt를 넘겨 받음", async () => {
    const fetchMock = vi.fn().mockResolvedValue(completion(JSON.stringify(ok)));
    vi.stubGlobal("fetch", fetchMock);
    await judgeAnswer(cfg, "q", hits, "a", "새 판정 기준");
    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content).toBe("새 판정 기준");
  });
  test("hitsFromInput: 저장한 입력 JSON의 chunks를 같은 순서의 SearchHit로", () => {
    const input = { query: "q", answer: "a", chunks: [{ id: "MC-001", section: "법 제2조 1호", text: "본문" }] };
    const [h] = hitsFromInput(input);
    expect(h.chunk).toMatchObject({ id: "MC-001", section: "법 제2조 1호", text: "본문" });
  });
  test("hitsFromInput: 필드가 빠진 입력이면 throw", () => {
    expect(() => hitsFromInput({ query: "q", answer: "a", chunks: [{ id: "MC-001" }] } as never)).toThrow(/입력/);
    expect(() => hitsFromInput({ answer: "a", chunks: [] } as never)).toThrow(/입력/);
  });
});
