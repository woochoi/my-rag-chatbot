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
