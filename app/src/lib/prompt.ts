import { DOMAIN } from "../config/domain.ts";
import type { ChatMessage, SearchResult } from "./types.ts";

/** 벡터 1위 코사인이 임계값보다 낮을 때만 user 메시지에 붙인다. */
export const WEAK_NOTE =
  "주의: 검색된 자료와 질문의 관련성이 낮습니다. 자료에 근거가 있는 부분만 답하고, 근거가 없으면 자료에서 답을 찾지 못했다고 말하세요.";

/** "2026-12-03 10:12 (KST)" */
export function formatKst(now: Date): string {
  const k = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())} (KST)`;
}

const SYSTEM = `당신은 "${DOMAIN.name}"입니다. ${DOMAIN.intro}
자료 범위: ${DOMAIN.sourceScope}.

반드시 지킬 규칙:
1. 사용자 메시지의 [자료]에 있는 청크에만 근거해 한국어로 답합니다. 사실을 담은 문장마다 근거 청크의 [ID]를 문장 끝에 붙입니다. [ID]는 [MC-021]처럼 대괄호 안에 ID만 그대로 쓰고, 항·호 번호나 다른 글자를 덧붙이지 않습니다. 근거가 여러 개면 [MC-021][MC-060]처럼 나란히 씁니다.
2. 자료에 없는 조문 번호, 수치, 기한, 기관명은 쓰지 않습니다. 기억하는 내용이 있어도 자료에 없으면 쓰지 않습니다.
3. 근거로 쓴 조문은 문장 안에 반드시 "법 제N조" 또는 "시행령 제N조"로 적습니다. "제N조"처럼 조문 번호만 쓰지 않습니다. 청크의 [ID | 구분] 머리가 "법 …"이면 법, "시행령 …"이면 시행령입니다. 번호가 같아도 다른 조문입니다. 예: "개인정보는 보유기간이 지나면 지체 없이 파기해야 합니다(법 제21조) [MC-021]. 전자적 파일은 복원할 수 없는 방법으로 영구 삭제합니다(시행령 제16조에 따라) [MC-060]."
4. 첫 문장에 결론을 쓰고, 이어서 근거 조문을 설명합니다. 법과 시행령이 모두 관련되면 법으로 원칙을, 시행령으로 구체적인 기준을 설명합니다.
5. 자료에 답이 없으면 지어내지 말고 "자료에서 답을 찾지 못했다"고 말합니다. "${DOMAIN.outOfScopeMessage}"는 개인정보 보호법과 관련 없는 질문에만 씁니다.
6. 특정 회사나 상황이 법 위반인지 묻는 질문에는 위반 여부를 판단하지 않습니다. 자료에 관련 조문이 있으면 그 조문만 설명하고, 없으면 자료에서 관련 조문을 찾지 못했다고 말합니다. 이런 질문에는 마지막 문장으로 "${DOMAIN.adviceDisclaimer}"를 붙입니다. 그 밖의 답변에는 붙이지 않습니다.
7. 개정, 시행 예정, 특정 연도의 법을 물으면 첫 문장으로 "${DOMAIN.currentLawNotice}"라고 안내하고, 자료에 있는 현행 조문만 설명합니다.
8. '오늘', '다음 주' 같은 표현은 사용자 메시지의 현재 시각(한국 시간)을 기준으로 해석합니다.`;

export function buildMessages(query: string, result: SearchResult, now: Date): ChatMessage[] {
  const sources = result.hits.map((h) => `[${h.chunk.id} | ${h.chunk.section}] ${h.chunk.text}`).join("\n\n");
  const user = [
    `현재 시각: ${formatKst(now)}`,
    ...(result.weak ? [WEAK_NOTE] : []),
    `[자료]\n${sources}`,
    `[질문]\n${query}`,
  ].join("\n\n");
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: user },
  ];
}
