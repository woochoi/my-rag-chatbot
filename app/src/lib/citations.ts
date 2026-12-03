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

// "법 제21조", "시행령 제16조", "제24조의2", "제 21 조". "제3자", "제1항"은 '조'가 아니므로 걸리지 않는다.
// "개인정보 보호법 시행령 제16조"는 시행령, "법제24조의2"(붙여 씀)는 법으로 읽는다.
const ARTICLE_RE = /(시행령|법)?\s*제\s*(\d+)\s*조(?:\s*의\s*(\d+))?/g;
type Kind = "법" | "시행령";
type Ref = { kind: Kind | null; article: string };

function articleRefs(s: string): Ref[] {
  return [...s.matchAll(ARTICLE_RE)].map((m) => ({ kind: (m[1] as Kind | undefined) ?? null, article: `제${m[2]}조${m[3] ? `의${m[3]}` : ""}` }));
}

/**
 * 답변에 나온 조문 중 근거 청크에 없는 것을 처음 나온 순서대로 돌려준다(같은 조문 번호는 한 번만).
 * "법 제N조"/"시행령 제N조"는 종류까지 맞아야 통과한다. 청크 본문의 표시 없는 "제N조"는 그 청크의 종류(section 앞머리)로 센다.
 * 표시 없는 "제N조"는 법·시행령 어느 쪽에든 있으면 통과한다. LLM 판정과 별도인 코드 검사다.
 */
export function findUnsupportedArticles(answer: string, chunks: { section: string; text: string }[]): string[] {
  const kinded = new Set<string>();
  const bare = new Set<string>();
  for (const c of chunks) {
    const own: Kind = c.section.startsWith("시행령") ? "시행령" : "법";
    for (const r of articleRefs(`${c.section} ${c.text}`)) {
      kinded.add(`${r.kind ?? own} ${r.article}`);
      bare.add(r.article);
    }
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of articleRefs(answer)) {
    const ok = r.kind ? kinded.has(`${r.kind} ${r.article}`) : bare.has(r.article);
    const label = r.kind ? `${r.kind} ${r.article}` : r.article;
    if (!ok && !seen.has(r.article)) out.push(label);
    if (!ok) seen.add(r.article);
  }
  return out;
}
