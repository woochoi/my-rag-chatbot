import { useState } from "react";
import { visibleChips } from "../lib/turn.ts";
import type { SearchHit } from "../lib/types.ts";

type Props = { hits: SearchHit[]; citedIds: Set<string> };

/** 출처 칩: 청크 ID·section·검색 방식·점수·원문 링크. 답변에 인용된 칩을 먼저 보여 준다. */
export function SourceChips({ hits, citedIds }: Props) {
  const [showAll, setShowAll] = useState(false);
  const cited = hits.filter((h) => citedIds.has(h.chunk.id));
  const { shown, hiddenCount } = visibleChips(hits, citedIds, showAll);
  return (
    <div className="sources">
      <h3>
        출처 {cited.length > 0 ? `· 인용 ${cited.length}개` : ""} · 검색 {hits.length}개{" "}
        {cited.length === 0 && "· 인용 없음 "}
        {(hiddenCount > 0 || showAll) && (
          <button className="toggle" onClick={() => setShowAll(!showAll)}>
            {showAll ? (cited.length ? "인용만 보기" : "검색 결과 접기") : "검색 결과 모두 보기"}
          </button>
        )}
      </h3>
      <div className="chips">
        {shown.map((h) => {
          const isDecree = h.chunk.section.startsWith("시행령");
          const isCited = citedIds.has(h.chunk.id);
          return (
            <div key={h.chunk.id} className={`chip ${isCited ? "cited" : "uncited"}`}>
              <div className="row">
                <strong>{h.chunk.id}</strong>
                <span className={`kind ${isDecree ? "decree" : "law"}`}>{isDecree ? "시행령" : "법"}</span>
                <span>{h.chunk.section.replace(/^(법|시행령) /, "")}</span>
              </div>
              <div className="row">
                <span className="meta">
                  {h.method === "vector" ? "벡터" : "BM25"} {h.score.toFixed(3)}
                </span>
                <a href={h.chunk.url} target="_blank" rel="noopener noreferrer">
                  원문 보기 ↗
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
