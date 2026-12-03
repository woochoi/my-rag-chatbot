import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { buildChunks, formatArticleNo, splitArticle, validateChunks, type SourceArticle } from "./chunks.ts";
import type { Chunk } from "./types.ts";

const SITE = "https://ismsp-study-class.vercel.app";
const long = (s: string) => s + " 가".repeat(70); // 120자 이상으로 늘리기

const ok: Chunk = {
  id: "MC-001",
  text: "개인정보 보호법 제21조(개인정보의 파기)\n" + long("① 개인정보처리자는 개인정보가 불필요하게 되었을 때에는 지체 없이 파기하여야 한다."),
  url: `${SITE}/articles/law/21`,
  section: "법 제21조 ①",
};

describe("formatArticleNo", () => {
  test("조문키를 조문 표기로", () => {
    expect(formatArticleNo("15")).toBe("제15조");
    expect(formatArticleNo("24의2")).toBe("제24조의2");
  });
});

describe("splitArticle", () => {
  const hang: SourceArticle = {
    kind: "law",
    key: "21",
    title: "개인정보의 파기",
    body: ["제21조(개인정보의 파기)", long("① 첫째 항"), long("② 둘째 항"), long("③ 셋째 항")].join("\n"),
  };

  test("항마다 하나씩, 머리말과 section", () => {
    const p = splitArticle(hang);
    expect(p.map((x) => x.section)).toEqual(["법 제21조 ①", "법 제21조 ②", "법 제21조 ③"]);
    for (const x of p) expect(x.text.startsWith("개인정보 보호법 제21조(개인정보의 파기)\n")).toBe(true);
  });

  test("본문의 원래 '제21조(제목)'은 한 번만 (머리말에만)", () => {
    expect(splitArticle(hang)[0].text.match(/제21조\(개인정보의 파기\)/g)).toHaveLength(1);
  });

  test("짧은 항은 다음 항과 합침", () => {
    const a = { ...hang, body: ["제21조(개인정보의 파기)", long("① 첫째 항"), "② 짧은 항", long("③ 셋째 항")].join("\n") };
    expect(splitArticle(a).map((x) => x.section)).toEqual(["법 제21조 ①", "법 제21조 ②~③"]);
  });

  test("마지막 항이 짧으면 앞 항과 합침", () => {
    const a = { ...hang, body: ["제21조(개인정보의 파기)", long("① 첫째 항"), long("② 둘째 항"), "③ 짧은 항"].join("\n") };
    expect(splitArticle(a).map((x) => x.section)).toEqual(["법 제21조 ①", "법 제21조 ②~③"]);
  });

  test("항이 없으면 호 단위, 짧은 도입문은 첫 호와 합침", () => {
    const a: SourceArticle = {
      kind: "law",
      key: "2",
      title: "정의",
      body: [
        "제2조(정의) 이 법에서 사용하는 용어의 뜻은 다음과 같다.",
        long('  1. "개인정보"란 살아 있는 개인에 관한 정보로서'),
        "    가. 성명 등",
        '  1의2. "가명처리"란 짧은 정의',
        long('  2. "처리"란 수집 등을 말한다.'),
      ].join("\n"),
    };
    const p = splitArticle(a);
    expect(p.map((x) => x.section)).toEqual(["법 제2조 1호", "법 제2조 1의2~2호"]);
    expect(p[0].text).toContain("이 법에서 사용하는 용어의 뜻은");
    expect(p[0].text).toContain("가. 성명 등");
  });

  test("항도 호도 없으면 조문 하나", () => {
    const a: SourceArticle = { kind: "law", key: "29", title: "안전조치의무", body: long("제29조(안전조치의무) 개인정보처리자는 조치를 하여야 한다.") };
    const p = splitArticle(a);
    expect(p).toHaveLength(1);
    expect(p[0].section).toBe("법 제29조");
    expect(p[0].text).toMatch(/^개인정보 보호법 제29조\(안전조치의무\)\n개인정보처리자는/);
  });

  test("시행령 머리말과 section", () => {
    const a: SourceArticle = { kind: "decree", key: "16", title: "개인정보의 파기방법", body: long("제16조(개인정보의 파기방법) 파기 방법은 다음과 같다.") };
    const p = splitArticle(a);
    expect(p[0].text.startsWith("개인정보 보호법 시행령 제16조(개인정보의 파기방법)\n")).toBe(true);
    expect(p[0].section).toBe("시행령 제16조");
  });
});

describe("buildChunks", () => {
  test("입력 순서대로 MC-001부터 번호, url은 kind별 조문 페이지", () => {
    const law: SourceArticle = { kind: "law", key: "24의2", title: "주민등록번호 처리의 제한", body: long("제24조의2(주민등록번호 처리의 제한) 본문") };
    const decree: SourceArticle = { kind: "decree", key: "16", title: "개인정보의 파기방법", body: long("제16조(개인정보의 파기방법) 본문") };
    const c = buildChunks([law, decree]);
    expect(c.map((x) => x.id)).toEqual(["MC-001", "MC-002"]);
    expect(c[0].url).toBe(`${SITE}/articles/law/24의2`);
    expect(c[1].url).toBe(`${SITE}/articles/decree/16`);
  });
});

describe("validateChunks", () => {
  test("올바른 청크는 오류 없음", () => {
    expect(validateChunks([ok]).errors).toEqual([]);
  });
  test("text가 120자 미만이면 오류 (ID 포함)", () => {
    expect(validateChunks([{ ...ok, text: "개인정보 보호법 제21조(개인정보의 파기)\n짧음" }]).errors[0]).toContain("MC-001");
  });
  test("id 형식이 MC-000이 아니면 오류", () => {
    expect(validateChunks([{ ...ok, id: "MC-1" }]).errors).not.toEqual([]);
  });
  test("id 중복이면 오류", () => {
    expect(validateChunks([ok, ok]).errors.join()).toContain("중복");
  });
  test("머리말이 없으면 오류", () => {
    expect(validateChunks([{ ...ok, text: long("① 머리말 없는 본문") }]).errors).not.toEqual([]);
  });
  test("url이 조문 페이지가 아니면 오류", () => {
    expect(validateChunks([{ ...ok, url: "https://example.com/21" }]).errors).not.toEqual([]);
  });
  test("section이 '법 ' 또는 '시행령 '으로 시작하지 않으면 오류", () => {
    expect(validateChunks([{ ...ok, section: "제21조 ①" }]).errors).not.toEqual([]);
  });
  test("머리말·section·url의 법령 구분이 서로 다르면 오류", () => {
    expect(validateChunks([{ ...ok, url: `${SITE}/articles/decree/21` }]).errors).not.toEqual([]);
    expect(validateChunks([{ ...ok, section: "시행령 제21조 ①" }]).errors).not.toEqual([]);
  });
  test("배열이 아니거나 필드가 빠지면 오류", () => {
    expect(validateChunks({}).errors).not.toEqual([]);
    expect(validateChunks([{ id: "MC-001" }]).errors).not.toEqual([]);
  });
  test("실제 public/chunks.json이 오류 없이 통과", async () => {
    const raw = JSON.parse(await readFile(new URL("../../public/chunks.json", import.meta.url), "utf8"));
    expect(validateChunks(raw).errors).toEqual([]);
  });
});
