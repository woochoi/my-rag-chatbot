import type { Chunk } from "./types.ts";

export const STUDY_SITE = "https://ismsp-study-class.vercel.app";
export const MIN_BODY = 120;

export type LawKind = "law" | "decree";
export type SourceArticle = { kind: LawKind; key: string; title: string; body: string };
export type ArticlePiece = { text: string; section: string };

const KIND_LABEL: Record<LawKind, string> = { law: "법", decree: "시행령" };
const KIND_HEADER: Record<LawKind, string> = { law: "개인정보 보호법", decree: "개인정보 보호법 시행령" };
const HANG = /^[\u2460-\u2473]/; // ①~⑳
const HO = /^\s{1,3}(\d+(?:의\d+)?)\.\s/; // "  1. ", "  1의2. "

/** "24의2" → "제24조의2" */
export function formatArticleNo(key: string): string {
  const m = key.match(/^(\d+)(의\d+)?$/);
  return m ? `제${m[1]}조${m[2] ?? ""}` : `제${key}조`;
}

type Unit = { labels: string[]; lines: string[] };
const bodyOf = (u: Unit) => u.lines.map((l) => l.trim()).filter(Boolean).join("\n");
const mergeUnits = (a: Unit, b: Unit): Unit => ({ labels: [...a.labels, ...b.labels], lines: [...a.lines, ...b.lines] });

function stripTitle(a: SourceArticle, firstLine: string): string {
  const prefix = `${formatArticleNo(a.key)}(${a.title})`;
  if (firstLine.startsWith(prefix)) return firstLine.slice(prefix.length);
  return firstLine.replace(/^제\d+조(의\d+)?\([^)]*\)/, "");
}

function toUnits(lines: string[]): { units: Unit[]; mode: "hang" | "ho" | "none" } {
  const mode = lines.some((l) => HANG.test(l.trimStart())) ? "hang" : lines.some((l) => HO.test(l)) ? "ho" : "none";
  if (mode === "none") return { units: [{ labels: [], lines }], mode };
  const units: Unit[] = [];
  for (const line of lines) {
    const t = line.trimStart();
    const label = mode === "hang" ? (HANG.test(t) ? t[0] : null) : (line.match(HO)?.[1] ?? null);
    if (label !== null) units.push({ labels: [label], lines: [line] });
    else if (units.length) units[units.length - 1].lines.push(line);
    else units.push({ labels: [], lines: [line] }); // 첫 항·호 앞의 도입문
  }
  return { units, mode };
}

/** 짧은(MIN_BODY 미만) 단위는 다음 단위와, 마지막이 짧으면 앞 단위와 합친다. */
function mergeShort(units: Unit[]): Unit[] {
  const out: Unit[] = [];
  let cur: Unit | null = null;
  for (const u of units) {
    cur = cur ? mergeUnits(cur, u) : u;
    if (bodyOf(cur).length >= MIN_BODY) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) {
    if (out.length) out[out.length - 1] = mergeUnits(out[out.length - 1], cur);
    else out.push(cur);
  }
  return out;
}

function rangeLabel(labels: string[], mode: "hang" | "ho" | "none"): string {
  if (mode === "none" || labels.length === 0) return "";
  const first = labels[0];
  const last = labels[labels.length - 1];
  const range = first === last ? first : `${first}~${last}`;
  return mode === "ho" ? `${range}호` : range;
}

/** 조문 하나를 PRD 5장 규칙(항 단위 → 없으면 호 단위, 짧은 단위 합치기, 머리말)으로 나눈다. */
export function splitArticle(a: SourceArticle): ArticlePiece[] {
  const [first, ...rest] = a.body.split("\n");
  const lines = [stripTitle(a, first), ...rest].filter((l) => l.trim() !== "");
  const { units, mode } = toUnits(lines);
  const header = `${KIND_HEADER[a.kind]} ${formatArticleNo(a.key)}(${a.title})`;
  return mergeShort(units).map((u) => {
    const label = rangeLabel(u.labels, mode);
    return {
      text: `${header}\n${bodyOf(u)}`,
      section: `${KIND_LABEL[a.kind]} ${formatArticleNo(a.key)}${label ? ` ${label}` : ""}`,
    };
  });
}

/** 입력 순서대로 나누고 MC-001부터 번호를 붙인다. */
export function buildChunks(articles: SourceArticle[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const a of articles) {
    for (const p of splitArticle(a)) {
      chunks.push({
        id: `MC-${String(chunks.length + 1).padStart(3, "0")}`,
        text: p.text,
        url: `${STUDY_SITE}/articles/${a.kind}/${a.key}`,
        section: p.section,
      });
    }
  }
  return chunks;
}

const HEADER_RE = /^개인정보 보호법 (시행령 )?제\d+조(의\d+)?\(/;
const URL_RE = new RegExp(`^${STUDY_SITE.replace(/[.]/g, "\\.")}/articles/(law|decree)/[^/]+$`);
const SECTION_RE = /^(법|시행령) 제\d+조/;

export function validateChunks(raw: unknown): { chunks: Chunk[]; errors: string[] } {
  if (!Array.isArray(raw)) return { chunks: [], errors: ["chunks.json은 배열이어야 합니다"] };
  const errors: string[] = [];
  const chunks: Chunk[] = [];
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    const c = item as Partial<Chunk>;
    const name = typeof c?.id === "string" ? c.id : `#${i}`;
    const missing = (["id", "text", "url", "section"] as const).filter((f) => typeof c?.[f] !== "string" || c[f] === "");
    if (missing.length) {
      errors.push(`${name}: 필드 누락 (${missing.join(", ")})`);
      return;
    }
    const { id, text, url, section } = c as Chunk;
    const before = errors.length;
    if (!/^MC-\d{3}$/.test(id)) errors.push(`${id}: id 형식은 MC-000이어야 합니다`);
    if (seen.has(id)) errors.push(`${id}: id 중복`);
    seen.add(id);
    if (text.length < MIN_BODY) errors.push(`${id}: text가 ${MIN_BODY}자 미만입니다 (${text.length}자)`);
    const header = text.match(HEADER_RE);
    const urlKind = url.match(URL_RE)?.[1];
    const sectionKind = section.match(SECTION_RE)?.[1];
    if (!header) errors.push(`${id}: text가 '개인정보 보호법 (시행령) 제N조(' 머리말로 시작하지 않습니다`);
    if (!urlKind) errors.push(`${id}: url이 ${STUDY_SITE}/articles/{law|decree}/ 조문 페이지가 아닙니다`);
    if (!sectionKind) errors.push(`${id}: section이 '법 ' 또는 '시행령 '으로 시작하지 않습니다`);
    if (header && urlKind && sectionKind) {
      const textKind = header[1] ? "decree" : "law";
      const secKind = sectionKind === "시행령" ? "decree" : "law";
      if (textKind !== urlKind || textKind !== secKind) errors.push(`${id}: 머리말·section·url의 법령 구분이 서로 다릅니다`);
    }
    if (errors.length === before) chunks.push(c as Chunk);
  });
  return { chunks, errors };
}
