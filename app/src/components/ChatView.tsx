import { useEffect, useRef, useState } from "react";
import { extractCitedIds, splitAnswer } from "../lib/citations.ts";
import { embedTexts, formatQuery } from "../lib/embed.ts";
import { buildMessages } from "../lib/prompt.ts";
import { DEFAULT_SEARCH, hybridSearch } from "../lib/search.ts";
import { streamChat } from "../lib/stream.ts";
import type { ApiConfig, DocStore, SearchResult } from "../lib/types.ts";
import { SourceChips } from "./SourceChips.tsx";

type Phase = "embedding" | "searching" | "generating" | "done" | "aborted" | "truncated" | "error";
type Turn = {
  id: number;
  question: string;
  phase: Phase;
  answer: string;
  result?: SearchResult;
  error?: string;
  thinking: boolean;
  lastActivity: number;
};

const SILENCE_MS = 30_000;
const EXAMPLES = [
  "개인정보의 정의가 뭐야?",
  "주민등록번호는 언제 처리할 수 있어?",
  "제3자 제공과 위탁은 어떻게 달라?",
  "개인정보는 어떤 방법으로 파기해야 해?",
  "내일 날씨 어때?",
];
const STEPS: { key: Phase; label: string }[] = [
  { key: "embedding", label: "임베딩" },
  { key: "searching", label: "검색" },
  { key: "generating", label: "생성" },
];
const ORDER: Phase[] = ["embedding", "searching", "generating", "done"];

type Props = { cfg: ApiConfig; store: DocStore | null; ready: boolean };

export function ChatView({ cfg, store, ready }: Props) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const busy = turns.some((t) => ["embedding", "searching", "generating"].includes(t.phase));

  // 생성 중에만 1초마다 시계를 돌려 '응답 없음' 안내를 갱신한다.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  const patch = (id: number, p: Partial<Turn> | ((t: Turn) => Partial<Turn>)) =>
    setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...(typeof p === "function" ? p(t) : p) } : t)));

  async function ask(q: string) {
    const text = q.trim();
    if (!text || !store || busy) return;
    const id = nextId.current++;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setQuestion("");
    setTurns((all) => [{ id, question: text, phase: "embedding", answer: "", thinking: false, lastActivity: Date.now() }, ...all]);
    try {
      const [vec] = await embedTexts(cfg, [formatQuery(text)]);
      if (ctrl.signal.aborted) return patch(id, { phase: "aborted" });
      patch(id, { phase: "searching" });
      const result = hybridSearch(vec, text, store);
      patch(id, { phase: "generating", result, lastActivity: Date.now() });
      const { status } = await streamChat(
        cfg,
        buildMessages(text, result, new Date()),
        ctrl.signal,
        (delta) => patch(id, (t) => ({ answer: t.answer + delta, lastActivity: Date.now() })),
        () => patch(id, { thinking: true, lastActivity: Date.now() }),
      );
      patch(id, { phase: status === "done" ? "done" : status });
    } catch (e) {
      patch(id, ctrl.signal.aborted ? { phase: "aborted" } : { phase: "error", error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
    }
  }

  return (
    <section>
      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <textarea
          value={question}
          placeholder={ready ? "개인정보 보호법에 대해 물어보세요" : "API 서버 연결을 확인하는 중이에요"}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask(question);
            }
          }}
        />
        {busy ? (
          <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>
            중지
          </button>
        ) : (
          <button type="submit" className="btn primary" disabled={!ready || !store || !question.trim()}>
            질문
          </button>
        )}
      </form>
      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button key={ex} type="button" disabled={busy || !ready} onClick={() => void ask(ex)}>
            {ex}
          </button>
        ))}
      </div>

      {turns.map((t) => (
        <TurnView key={t.id} turn={t} now={now} />
      ))}
    </section>
  );
}

function TurnView({ turn: t, now }: { turn: Turn; now: number }) {
  const cited = extractCitedIds(t.answer);
  const retrieved = new Set(t.result?.hits.map((h) => h.chunk.id) ?? []);
  const silent = t.phase === "generating" && now - t.lastActivity > SILENCE_MS;
  const idx = ORDER.indexOf(t.phase);
  return (
    <article className="card turn">
      <div className="question">Q. {t.question}</div>
      <div className="steps">
        {STEPS.map((s, i) => {
          const state = t.phase === s.key ? "active" : idx > i || t.phase === "done" ? "done" : "";
          return (
            <span key={s.key} className={`step ${state}`}>
              {state === "done" ? "✓ " : ""}
              {s.label}
            </span>
          );
        })}
      </div>

      {t.result?.weak && (
        <div className="note warn">
          근거가 약해요: 가장 가까운 조문의 유사도가 {t.result.topCosine.toFixed(3)}로 기준({DEFAULT_SEARCH.weakThreshold})보다 낮아요. 답변을 원문과 꼭 대조하세요.
        </div>
      )}

      <div className="answer">
        {splitAnswer(t.answer).map((p, i) =>
          p.type === "cite" ? (
            <span key={i} className={`cite ${retrieved.has(p.text) ? "" : "unknown"}`} title={retrieved.has(p.text) ? "" : "검색 결과에 없는 ID"}>
              {p.text}
            </span>
          ) : p.type === "bold" ? (
            <strong key={i}>{p.text}</strong>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </div>

      {t.phase === "generating" && !t.answer && <div className="note muted">{t.thinking ? "생각 중…" : "답변을 기다리는 중…"}</div>}
      {silent && <div className="note muted">응답 없음 ({SILENCE_MS / 1000}초). 생각 중일 수 있으니 잠시 기다려 주세요.</div>}
      {t.phase === "aborted" && <div className="note muted">중지했어요. 받은 부분까지 남겨 두었어요.</div>}
      {t.phase === "truncated" && <div className="note warn">응답이 중단됐어요. 받은 부분까지만 표시해요.</div>}
      {t.phase === "error" && <div className="note error">{t.error}</div>}

      {t.result && <SourceChips hits={t.result.hits} citedIds={new Set(cited)} />}
    </article>
  );
}
