import { authHeaders, httpErrorMessage, trimBase } from "./api.ts";
import type { ApiConfig, Chunk } from "./types.ts";

export const EMBED_DIM = 768;
/** embeddinggemma 모델 카드의 검색용 접두어. 문서와 질문에 반드시 같은 규칙을 쓴다. */
export const QUERY_PREFIX = "task: search result | query: ";
export const DOC_PREFIX = "title: {section} | text: ";

export const formatQuery = (q: string) => QUERY_PREFIX + q;
export const formatDoc = (c: Chunk) => DOC_PREFIX.replace("{section}", c.section) + c.text;

export function l2normalize(v: number[]): number[] {
  const norm = Math.hypot(...v);
  if (!(norm > 0)) throw new Error("임베딩 벡터의 길이가 0이에요");
  return v.map((x) => x / norm);
}

/** Ollama OpenAI 호환 `/embeddings`로 임베딩하고, 768차원·유한값을 확인한 뒤 L2 정규화한다. */
export async function embedTexts(cfg: ApiConfig, inputs: string[]): Promise<number[][]> {
  let res: Response;
  try {
    res = await fetch(`${trimBase(cfg.baseUrl)}/embeddings`, {
      method: "POST",
      headers: { ...authHeaders(cfg), "Content-Type": "application/json" },
      body: JSON.stringify({ model: cfg.embedModel, input: inputs }),
    });
  } catch {
    // 브라우저는 서버 꺼짐과 CORS 차단을 모두 TypeError로만 알려 준다.
    throw new Error(`임베딩 요청 실패: ${httpErrorMessage(0)}`);
  }
  if (!res.ok) throw new Error(`임베딩 요청 실패: ${httpErrorMessage(res.status)}`);
  const body = (await res.json()) as { data?: { index: number; embedding: unknown[] }[] };
  const data = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
  if (data.length !== inputs.length) throw new Error(`임베딩 개수 불일치: 입력 ${inputs.length}개, 응답 ${data.length}개`);
  return data.map(({ embedding }, i) => {
    if (embedding.length !== EMBED_DIM) throw new Error(`임베딩 차원 불일치: ${embedding.length} (기대 ${EMBED_DIM}), 입력 #${i}`);
    if (!embedding.every((x) => typeof x === "number" && Number.isFinite(x))) throw new Error(`임베딩에 유한하지 않은 값이 있어요: 입력 #${i}`);
    return l2normalize(embedding as number[]);
  });
}
