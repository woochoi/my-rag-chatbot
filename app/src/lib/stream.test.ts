import { afterEach, describe, expect, test, vi } from "vitest";
import { parseSSE, streamChat } from "./stream.ts";
import type { ApiConfig, ChatMessage } from "./types.ts";

const cfg: ApiConfig = { baseUrl: "http://localhost:11434/v1", apiKey: "ollama", chatModel: "gpt-oss:20b", embedModel: "embeddinggemma" };
const messages: ChatMessage[] = [{ role: "user", content: "안녕" }];
const frame = (delta: object) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`;

afterEach(() => vi.unstubAllGlobals());

describe("parseSSE", () => {
  test("content는 delta 이벤트", () => {
    expect(parseSSE(frame({ content: "안녕" }))).toEqual({ events: [{ type: "delta", text: "안녕" }], rest: "" });
  });
  test("두 조각으로 나뉜 data 줄은 rest로 넘겨 이어 붙임", () => {
    const full = frame({ content: "파기" });
    const a = parseSSE(full.slice(0, 20));
    expect(a.events).toEqual([]);
    expect(parseSSE(a.rest + full.slice(20)).events).toEqual([{ type: "delta", text: "파기" }]);
  });
  test("data: [DONE]은 done", () => {
    expect(parseSSE("data: [DONE]\n\n").events).toEqual([{ type: "done" }]);
  });
  test("gpt-oss 추론 프레임(content 빈 문자열 + reasoning)은 reasoning 이벤트만, 글자는 없음", () => {
    expect(parseSSE(frame({ content: "", reasoning: "The user" })).events).toEqual([{ type: "reasoning" }]);
  });
  test("{error:{message}}는 error 이벤트", () => {
    expect(parseSSE(`data: {"error":{"message":"model not found"}}\n\n`).events).toEqual([{ type: "error", message: "model not found" }]);
  });
  test("빈 줄과 data가 아닌 줄은 무시, \\r\\n도 처리", () => {
    expect(parseSSE(": ping\r\n\r\n" + frame({ content: "a" }).replace(/\n/g, "\r\n")).events).toEqual([{ type: "delta", text: "a" }]);
  });
});

function streamResponse(parts: string[], status = 200) {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      for (const p of parts) ctrl.enqueue(enc.encode(p));
      ctrl.close();
    },
  });
  return new Response(body, { status, headers: { "Content-Type": "text/event-stream" } });
}

describe("streamChat", () => {
  test("본문에 model, messages, stream:true, 주소는 /chat/completions", async () => {
    const fn = vi.fn(async (_u: string, _i?: RequestInit) => streamResponse([frame({ content: "a" }), "data: [DONE]\n\n"]));
    vi.stubGlobal("fetch", fn);
    await streamChat(cfg, messages, new AbortController().signal, () => {});
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    expect(JSON.parse(String(init?.body))).toEqual({ model: "gpt-oss:20b", messages, stream: true });
  });
  test("delta를 순서대로 onDelta로, [DONE]이면 done", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => streamResponse([frame({ content: "", reasoning: "x" }), frame({ content: "개인" }), frame({ content: "정보" }), "data: [DONE]\n\n"])));
    const got: string[] = [];
    const r = await streamChat(cfg, messages, new AbortController().signal, (t) => got.push(t));
    expect(got.join("")).toBe("개인정보");
    expect(r.status).toBe("done");
  });
  test("[DONE] 없이 끝나면 truncated, 받은 글자는 전달됨", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => streamResponse([frame({ content: "부분" })])));
    const got: string[] = [];
    const r = await streamChat(cfg, messages, new AbortController().signal, (t) => got.push(t));
    expect(r.status).toBe("truncated");
    expect(got).toEqual(["부분"]);
  });
  test("abort하면 aborted, 그 전 글자는 전달됨", async () => {
    const ctrl = new AbortController();
    const enc = new TextEncoder();
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => new Response(new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(frame({ content: "앞" })));
        init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
      },
    }))));
    const got: string[] = [];
    const r = await streamChat(cfg, messages, ctrl.signal, (t) => { got.push(t); ctrl.abort(); });
    expect(r.status).toBe("aborted");
    expect(got).toEqual(["앞"]);
  });
  test("error 프레임이면 그 메시지로 throw", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => streamResponse([`data: {"error":{"message":"boom"}}\n\n`])));
    await expect(streamChat(cfg, messages, new AbortController().signal, () => {})).rejects.toThrow("boom");
  });
  test("HTTP 404면 모델명 확인 안내로 throw", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    await expect(streamChat(cfg, messages, new AbortController().signal, () => {})).rejects.toThrow("모델명");
  });
  test("onReasoning은 추론 프레임마다 호출", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => streamResponse([frame({ content: "", reasoning: "a" }), frame({ content: "", reasoning: "b" }), "data: [DONE]\n\n"])));
    const onReasoning = vi.fn();
    await streamChat(cfg, messages, new AbortController().signal, () => {}, onReasoning);
    expect(onReasoning).toHaveBeenCalledTimes(2);
  });
});
