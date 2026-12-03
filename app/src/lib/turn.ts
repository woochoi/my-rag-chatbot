import type { SearchHit } from "./types.ts";

/** 질문을 보낼 수 있는지. 버튼과 Enter 키가 같은 조건을 쓴다(벡터 파일 불일치·연결 실패면 막는다). */
export function canAsk(s: { text: string; hasStore: boolean; ready: boolean; busy: boolean }): boolean {
  return s.text.trim().length > 0 && s.hasStore && s.ready && !s.busy;
}

/**
 * 출처 칩: 답변이 인용한 칩을 먼저 보여 주고 나머지는 펼칠 때만 보여 준다.
 * 인용이 하나도 없으면(범위 밖 답변, PRD 6장) 칩을 붙이지 않고 펼칠 수만 있게 한다.
 */
export function visibleChips(hits: SearchHit[], citedIds: Set<string>, showAll: boolean): { shown: SearchHit[]; hiddenCount: number } {
  const cited = hits.filter((h) => citedIds.has(h.chunk.id));
  const rest = hits.filter((h) => !citedIds.has(h.chunk.id));
  const shown = showAll ? [...cited, ...rest] : cited;
  return { shown, hiddenCount: hits.length - shown.length };
}
