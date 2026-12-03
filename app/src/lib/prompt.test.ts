import { describe, expect, test } from "vitest";
import { DOMAIN } from "../config/domain.ts";
import { WEAK_NOTE, buildMessages, formatKst } from "./prompt.ts";
import type { DocChunk, SearchResult } from "./types.ts";

const c1: DocChunk = {
  id: "MC-021",
  text: "개인정보 보호법 제21조(개인정보의 파기)\n① 개인정보처리자는 … 파기하여야 한다.",
  url: "https://ismsp-study-class.vercel.app/articles/law/21",
  section: "법 제21조 ①",
  vector: [],
};
const c2: DocChunk = { ...c1, id: "MC-060", section: "시행령 제16조 ①~②", url: "https://ismsp-study-class.vercel.app/articles/decree/16" };
const result = (weak: boolean): SearchResult => ({
  hits: [
    { chunk: c1, score: 0.6, method: "vector" },
    { chunk: c2, score: 1, method: "bm25" },
  ],
  topCosine: weak ? 0.2 : 0.6,
  weak,
});
const now = new Date("2026-12-03T01:12:00Z"); // KST 10:12

describe("formatKst", () => {
  test("한국 시간 'YYYY-MM-DD HH:mm (KST)'", () => {
    expect(formatKst(now)).toBe("2026-12-03 10:12 (KST)");
  });
});

describe("buildMessages", () => {
  const [system, user] = buildMessages("개인정보는 어떻게 파기해?", result(false), now);

  test("system, user 두 메시지", () => {
    expect(system.role).toBe("system");
    expect(user.role).toBe("user");
  });
  test("청크는 검색 순서대로 '[ID | section] 본문' 형식, url은 넣지 않음", () => {
    expect(user.content).toContain(`[MC-021 | 법 제21조 ①] ${c1.text}`);
    expect(user.content.indexOf("[MC-021 |")).toBeLessThan(user.content.indexOf("[MC-060 |"));
    expect(user.content).not.toContain("https://");
  });
  test("질문과 KST 시각", () => {
    expect(user.content).toContain("[질문]\n개인정보는 어떻게 파기해?");
    expect(user.content).toContain("2026-12-03 10:12 (KST)");
  });
  test("system: [ID] 인용, 자료 밖이면 찾지 못했다고, 근거 밖 조문 번호 금지", () => {
    expect(system.content).toContain("[ID]");
    expect(system.content).toContain("찾지 못했다");
    expect(system.content).toContain("자료에 없는 조문 번호");
  });
  test("system: 법과 시행령 구분 표기", () => {
    expect(system.content).toContain("법 제N조");
    expect(system.content).toContain("시행령 제N조");
  });
  test("system: 범위 밖 안내, 법률 자문 아님, 현행법 기준 문구", () => {
    expect(system.content).toContain(DOMAIN.outOfScopeMessage);
    expect(system.content).toContain(DOMAIN.adviceDisclaimer);
    expect(system.content).toContain(DOMAIN.currentLawNotice);
  });
  test("weak일 때만 근거 약함 안내 줄", () => {
    expect(user.content).not.toContain(WEAK_NOTE);
    expect(buildMessages("질문", result(true), now)[1].content).toContain(WEAK_NOTE);
  });
  // Task 8 평가(baseline)에서 나온 문제에 맞춘 문구. README 참고.
  test("system v2: 인용 문장마다 '법 제N조'/'시행령 제N조'를 [ID] 앞에 쓰도록 예시", () => {
    expect(system.content).toContain("시행령 제16조에 따라");
    expect(system.content).toContain("조문 번호만 쓰지 않습니다");
  });
  test("system v2: 범위 밖 문구와 자문 아님 문구는 해당할 때만, 그 밖에는 붙이지 않음", () => {
    expect(system.content).toContain("관련 없는 질문에만");
    expect(system.content).toContain("그 밖의 답변에는 붙이지 않습니다");
  });
  test("system v2: 개정·시행 예정·연도 질문은 첫 문장이 현행법 안내", () => {
    expect(system.content).toContain(`첫 문장으로 "${DOMAIN.currentLawNotice}"`);
  });
});
