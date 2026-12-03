import { authHeaders, httpErrorMessage, trimBase } from "./api.ts";
import type { ApiConfig, ChatMessage } from "./types.ts";

export type SSEEvent =
  | { type: "delta"; text: string }
  | { type: "reasoning" } // gpt-oss가 생각하는 중. 글자는 답변에 붙이지 않는다.
  | { type: "done" }
  | { type: "error"; message: string };

export type StreamStatus = "done" | "aborted" | "truncated";

/** 완성된 줄만 해석하고, 마지막의 덜 받은 줄은 rest로 돌려준다. */
export function parseSSE(buffer: string): { events: SSEEvent[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: SSEEvent[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") {
      events.push({ type: "done" });
      continue;
    }
    let obj: { error?: { message?: string } | string; choices?: { delta?: { content?: string; reasoning?: string } }[] };
    try {
      obj = JSON.parse(payload);
    } catch {
      events.push({ type: "error", message: "응답을 해석하지 못했어요" });
      continue;
    }
    if (obj.error) {
      events.push({ type: "error", message: typeof obj.error === "string" ? obj.error : (obj.error.message ?? "알 수 없는 오류") });
      continue;
    }
    const delta = obj.choices?.[0]?.delta;
    if (typeof delta?.content === "string" && delta.content !== "") events.push({ type: "delta", text: delta.content });
    else if (delta?.reasoning) events.push({ type: "reasoning" });
  }
  return { events, rest };
}

const isAbort = (e: unknown, signal: AbortSignal) => signal.aborted || (e instanceof DOMException && e.name === "AbortError");

/**
 * 스트리밍 답변을 받아 글자를 onDelta로 넘긴다.
 * 중지하면 aborted, [DONE] 없이 끝나면 truncated. 이미 넘긴 글자는 그대로 남는다.
 */
export async function streamChat(
  cfg: ApiConfig,
  messages: ChatMessage[],
  signal: AbortSignal,
  onDelta: (text: string) => void,
  onReasoning?: () => void,
): Promise<{ status: StreamStatus }> {
  let res: Response;
  try {
    res = await fetch(`${trimBase(cfg.baseUrl)}/chat/completions`, {
      method: "POST",
      headers: { ...authHeaders(cfg), "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({ model: cfg.chatModel, messages, stream: true }),
    });
  } catch (e) {
    if (isAbort(e, signal)) return { status: "aborted" };
    throw new Error(httpErrorMessage(0));
  }
  if (!res.ok || !res.body) throw new Error(httpErrorMessage(res.status));

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSSE(buffer);
      buffer = parsed.rest;
      for (const ev of parsed.events) {
        if (ev.type === "delta") onDelta(ev.text);
        else if (ev.type === "reasoning") onReasoning?.();
        else if (ev.type === "error") throw new Error(ev.message);
        else return { status: "done" };
      }
    }
  } catch (e) {
    if (isAbort(e, signal)) return { status: "aborted" };
    throw e;
  }
  const tail = parseSSE(buffer + "\n").events;
  if (tail.some((e) => e.type === "done")) return { status: "done" };
  return { status: signal.aborted ? "aborted" : "truncated" };
}
