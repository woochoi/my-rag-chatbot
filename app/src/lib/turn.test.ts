import { describe, expect, test } from "vitest";
import { canAsk, visibleChips } from "./turn.ts";
import type { SearchHit } from "./types.ts";

describe("리뷰 #2: canAsk", () => {
  const base = { text: "파기 방법은?", hasStore: true, ready: true, busy: false };
  test("준비됐으면 질문 가능", () => {
    expect(canAsk(base)).toBe(true);
  });
  test("ready가 false(연결 안 됨, 벡터 파일 불일치)면 Enter로도 질문 불가", () => {
    expect(canAsk({ ...base, ready: false })).toBe(false);
  });
  test("빈 질문, 저장소 없음, 처리 중이면 불가", () => {
    expect(canAsk({ ...base, text: "  " })).toBe(false);
    expect(canAsk({ ...base, hasStore: false })).toBe(false);
    expect(canAsk({ ...base, busy: true })).toBe(false);
  });
});

const hit = (id: string): SearchHit => ({ chunk: { id, section: "법 제2조 1호", text: "t", url: "u", vector: [] }, score: 0.5, method: "vector" });
const hits = [hit("MC-001"), hit("MC-002"), hit("MC-003")];

describe("리뷰 #3: visibleChips", () => {
  test("인용이 있으면 인용 칩만, 나머지는 펼치기 전까지 숨김", () => {
    const v = visibleChips(hits, new Set(["MC-002"]), false);
    expect(v.shown.map((h) => h.chunk.id)).toEqual(["MC-002"]);
    expect(v.hiddenCount).toBe(2);
  });
  test("인용이 없으면(범위 밖 답변) 칩을 붙이지 않고 펼칠 수만 있음", () => {
    const v = visibleChips(hits, new Set(), false);
    expect(v.shown).toEqual([]);
    expect(v.hiddenCount).toBe(3);
  });
  test("펼치면 인용 칩 먼저, 그다음 나머지", () => {
    const v = visibleChips(hits, new Set(["MC-003"]), true);
    expect(v.shown.map((h) => h.chunk.id)).toEqual(["MC-003", "MC-001", "MC-002"]);
    expect(v.hiddenCount).toBe(0);
  });
});
