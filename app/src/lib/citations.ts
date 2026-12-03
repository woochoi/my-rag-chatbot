export type AnswerPart = { type: "text" | "bold" | "cite"; text: string };

/** 답변에서 [MC-000] 인용 ID를 처음 나온 순서대로, 중복 없이 뽑는다. */
export function extractCitedIds(answer: string): string[] {
  return [...new Set([...answer.matchAll(/\[(MC-\d{3})\]/g)].map((m) => m[1]))];
}

/** 화면 표시용: **굵게** 와 [MC-000] 인용을 조각으로 나눈다. */
export function splitAnswer(answer: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  const re = /\*\*([^*\n]+)\*\*|\[(MC-\d{3})\]/g;
  let last = 0;
  for (const m of answer.matchAll(re)) {
    if (m.index > last) parts.push({ type: "text", text: answer.slice(last, m.index) });
    parts.push(m[1] !== undefined ? { type: "bold", text: m[1] } : { type: "cite", text: m[2] });
    last = m.index + m[0].length;
  }
  if (last < answer.length) parts.push({ type: "text", text: answer.slice(last) });
  return parts;
}

// "제21조", "제24조의2", "제 21 조". "제3자", "제1항"은 '조'가 아니므로 걸리지 않는다.
const ARTICLE_RE = /제\s*(\d+)\s*조(?:\s*의\s*(\d+))?/g;
const articleRefs = (s: string) => [...s.matchAll(ARTICLE_RE)].map((m) => `제${m[1]}조${m[2] ? `의${m[2]}` : ""}`);

/**
 * 답변에 나온 조문 번호 중 근거 청크 본문 어디에도 없는 것을 처음 나온 순서대로 돌려준다.
 * 번호만 비교한다(법·시행령 구분은 하지 않음). LLM 판정과 별도인 코드 검사다.
 */
export function findUnsupportedArticles(answer: string, chunkTexts: string[]): string[] {
  const known = new Set(chunkTexts.flatMap(articleRefs));
  return [...new Set(articleRefs(answer))].filter((a) => !known.has(a));
}
