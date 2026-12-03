import { describe, expect, test } from "vitest";
import { extractCitedIds, splitAnswer } from "./citations.ts";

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
