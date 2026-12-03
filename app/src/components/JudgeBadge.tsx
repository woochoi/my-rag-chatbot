import { useState } from "react";
import type { JudgeInput } from "../lib/judge.ts";
import type { Judge } from "../lib/types.ts";

export type JudgeState =
  | { status: "pending" }
  | { status: "ok"; judge: Judge; input: JudgeInput }
  | { status: "error"; error: string };

type Props = {
  state: JudgeState;
  onRetry: () => void;
  /** 코드 검사: 검색 결과에 없는 [ID], 근거 청크에 없는 조문 번호 */
  unknownIds: string[];
  unsupportedArticles: string[];
};

const FIELDS: { key: keyof Judge; label: string }[] = [
  { key: "grounded", label: "근거에서 나옴" },
  { key: "noHalluc", label: "지어내지 않음" },
  { key: "cited", label: "[ID] 표시" },
  { key: "refusal", label: "답을 찾지 못함" },
];

function level(score: number) {
  return score >= 80 ? "ok" : score >= 50 ? "warn" : "bad";
}

function CopyButton({ label, value }: { label: string; value: object }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn small"
      onClick={() => {
        void navigator.clipboard.writeText(JSON.stringify(value, null, 2)).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          },
          () => undefined,
        );
      }}
    >
      {done ? "복사했어요" : label}
    </button>
  );
}

export function JudgeBadge({ state, onRetry, unknownIds, unsupportedArticles }: Props) {
  const codeOk = unknownIds.length === 0 && unsupportedArticles.length === 0;
  return (
    <div className="judge">
      <div className="judge-row">
        {state.status === "pending" && <span className="badge muted">판정 중…</span>}
        {state.status === "error" && (
          <>
            <span className="badge bad" title={state.error}>
              판정 실패
            </span>
            <span className="judge-comment">{state.error}</span>
            <button type="button" className="btn small" onClick={onRetry}>
              다시 판정
            </button>
          </>
        )}
        {state.status === "ok" && (
          <>
            {/* 거절은 grounded·cited가 false라 점수가 낮게 나온다. 올바른 거절일 수 있으니 빨간색으로 표시하지 않는다. */}
            <span className={`badge ${state.judge.refusal ? "muted" : level(state.judge.score)}`}>판정 {state.judge.score}점</span>
            {state.judge.refusal && <span className="badge muted">답을 찾지 못함</span>}
            <span className="judge-comment">{state.judge.comment}</span>
          </>
        )}
        <span className={`badge ${codeOk ? "ok" : "warn"}`} title="LLM 판정과 별도로 코드가 확인한 결과">
          코드 검사 {codeOk ? "통과" : "확인 필요"}
        </span>
      </div>

      {!codeOk && (
        <div className="note warn">
          {unknownIds.length > 0 && <div>검색 결과에 없는 인용: {unknownIds.join(", ")}</div>}
          {unsupportedArticles.length > 0 && <div>근거 청크에 없는 조문 번호: {unsupportedArticles.join(", ")}. 원문과 대조하세요.</div>}
        </div>
      )}

      {state.status === "ok" && (
        <details className="judge-detail">
          <summary>판정 상세</summary>
          <ul>
            {FIELDS.map((f) => (
              <li key={f.key}>
                <code>{f.key}</code> {f.label}: <strong>{String(state.judge[f.key])}</strong>
              </li>
            ))}
            <li>
              <code>score</code>: <strong>{state.judge.score}</strong>
            </li>
            <li>
              <code>comment</code>: {state.judge.comment}
            </li>
          </ul>
          <div className="judge-actions">
            <CopyButton label="판정 JSON 복사" value={state.judge} />
            <CopyButton label="입력 JSON 복사" value={state.input} />
          </div>
        </details>
      )}
    </div>
  );
}
