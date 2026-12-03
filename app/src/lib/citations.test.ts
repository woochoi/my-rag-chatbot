import { describe, expect, test } from "vitest";
import { extractCitedIds, findUnsupportedArticles, splitAnswer } from "./citations.ts";

describe("extractCitedIds", () => {
  test("[MC-000] 형식만, 중복 없이 처음 나온 순서", () => {
    expect(extractCitedIds("가 [MC-021] 나 [MC-060][MC-021] 다 MC-099 [MC-1]")).toEqual(["MC-021", "MC-060"]);
  });
});

describe("splitAnswer", () => {
  test("인용과 굵은 글씨를 조각으로 나눔", () => {
    expect(splitAnswer("**파기**는 지체 없이 [MC-021].")).toEqual([
      { type: "bold", text: "파기" },
      { type: "text", text: "는 지체 없이 " },
      { type: "cite", text: "MC-021" },
      { type: "text", text: "." },
    ]);
  });
  test("닫히지 않은 ** 는 글자 그대로", () => {
    expect(splitAnswer("**스트리밍 중")).toEqual([{ type: "text", text: "**스트리밍 중" }]);
  });
});

describe("findUnsupportedArticles", () => {
  // 청크는 { section, text }. 법 청크 본문의 맨 "제N조"는 법, 시행령 청크 본문의 맨 "제N조"는 시행령, "법 제N조"는 법을 가리킨다.
  const chunks = [
    { section: "법 제21조 ①", text: "개인정보 보호법 제21조(개인정보의 파기) ① 개인정보처리자는 … 제24조의2제1항에 따라 … 제3자에게" },
    { section: "시행령 제16조 ①~②", text: "개인정보 보호법 시행령 제16조(개인정보의 파기방법) ① 법 제21조에 따라 … 제15조에 따른" },
  ];
  test("근거 청크에 있는 조문은 통과, 없는 조문만 처음 나온 순서대로", () => {
    const answer = "법 제21조와 시행령 제16조에 따라 [MC-021]. 법 제13조와 제24조의2, 제17조, 다시 제13조.";
    expect(findUnsupportedArticles(answer, chunks)).toEqual(["법 제13조", "제17조"]);
  });
  test("제24조는 제24조의2와 다른 조문", () => {
    expect(findUnsupportedArticles("법 제24조", chunks)).toEqual(["법 제24조"]);
  });
  test("'제3자', '제1항'은 조문 번호가 아님", () => {
    expect(findUnsupportedArticles("제3자 제공은 제1항 제2호에 따라", chunks)).toEqual([]);
  });
  test("'제 21 조'처럼 띄어 써도 같은 조문", () => {
    expect(findUnsupportedArticles("법 제 21 조", chunks)).toEqual([]);
  });
  test("리뷰 #4: 번호가 같아도 법·시행령이 다르면 근거 없음 (법 제16조, 시행령 제21조)", () => {
    expect(findUnsupportedArticles("법 제16조와 시행령 제21조에 따라", chunks)).toEqual(["법 제16조", "시행령 제21조"]);
  });
  test("시행령 청크 본문의 맨 '제15조'는 시행령 제15조, '법 제21조'는 법 제21조로 셈", () => {
    expect(findUnsupportedArticles("시행령 제15조와 법 제21조", chunks)).toEqual([]);
    expect(findUnsupportedArticles("법 제15조", chunks)).toEqual(["법 제15조"]);
  });
  test("'개인정보 보호법 시행령 제16조'와 '법제24조의2'(붙여 씀)도 구분", () => {
    expect(findUnsupportedArticles("개인정보 보호법 시행령 제16조, 법제24조의2", chunks)).toEqual([]);
  });
  test("법·시행령 표시 없는 '제N조'는 어느 쪽이든 있으면 통과", () => {
    expect(findUnsupportedArticles("제16조와 제21조", chunks)).toEqual([]);
  });
});
