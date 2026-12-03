export type Chunk = { id: string; text: string; url: string; section: string };
export type DocChunk = Chunk & { vector: number[] };
export type DocStore = {
  meta: { embedModel: string; dim: number; docPrefix: string; queryPrefix: string; createdAt: string };
  chunks: DocChunk[];
};
export type ApiConfig = { baseUrl: string; apiKey: string; chatModel: string; embedModel: string };
export type SearchHit = { chunk: DocChunk; score: number; method: "vector" | "bm25" };
export type SearchResult = { hits: SearchHit[]; topCosine: number; weak: boolean };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type Judge = { grounded: boolean; noHalluc: boolean; cited: boolean; refusal: boolean; score: number; comment: string };
