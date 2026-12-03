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
  const texts = [
    "개인정보 보호법 제21조(개인정보의 파기) ① 개인정보처리자는 … 제24조의2제1항에 따라 … 제3자에게",
    "개인정보 보호법 시행령 제16조(개인정보의 파기방법) ① 법 제21조에 따라",
  ];
  test("근거 청크에 있는 조문은 통과, 없는 조문만 처음 나온 순서대로", () => {
    const answer = "법 제21조와 시행령 제16조에 따라 [MC-021]. 법 제13조와 제24조의2, 제17조, 다시 제13조.";
    expect(findUnsupportedArticles(answer, texts)).toEqual(["제13조", "제17조"]);
  });
  test("제24조는 제24조의2와 다른 조문", () => {
    expect(findUnsupportedArticles("법 제24조", texts)).toEqual(["제24조"]);
  });
  test("'제3자', '제1항'은 조문 번호가 아님", () => {
    expect(findUnsupportedArticles("제3자 제공은 제1항 제2호에 따라", texts)).toEqual([]);
  });
  test("'제 21 조'처럼 띄어 써도 같은 조문", () => {
    expect(findUnsupportedArticles("법 제 21 조", texts)).toEqual([]);
  });
});
