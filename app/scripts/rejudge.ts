// 사용법: node scripts/rejudge.ts saved-input.json [--prompt=judge-prompt.txt]
// 배지 상세의 "입력 JSON 복사"로 저장한 파일(또는 eval/inputs/*.json)로 다시 판정한다.
// --prompt를 주면 그 파일의 내용을 판정 프롬프트로 쓴다(모델이 하나라 판정 프롬프트만 바꿔 비교).
// 주소·키·모델은 환경 변수로만 받고 파일에 저장하지 않는다:
//   OLLAMA_BASE_URL(기본 http://localhost:11434/v1), API_KEY(기본 ollama), CHAT_MODEL(기본 gpt-oss:20b)
import { readFileSync } from "node:fs";
import { JUDGE_PROMPT, hitsFromInput, judgeAnswer, type JudgeInput } from "../src/lib/judge.ts";
import type { ApiConfig } from "../src/lib/types.ts";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const promptFile = args.find((a) => a.startsWith("--prompt="))?.slice("--prompt=".length);
if (!file) {
  console.error("사용법: node scripts/rejudge.ts saved-input.json [--prompt=judge-prompt.txt]");
  process.exit(1);
}

const cfg: ApiConfig = {
  baseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
  apiKey: process.env.API_KEY ?? "ollama",
  chatModel: process.env.CHAT_MODEL ?? "gpt-oss:20b",
  embedModel: "",
};
const input = JSON.parse(readFileSync(file, "utf8")) as JudgeInput;
const prompt = promptFile ? readFileSync(promptFile, "utf8").trim() : JUDGE_PROMPT;

try {
  const { judge } = await judgeAnswer(cfg, input.query, hitsFromInput(input), input.answer, prompt);
  console.log(JSON.stringify({ file, prompt: promptFile ?? "기본(PDF 7장)", judge }));
} catch (e) {
  console.error(`판정 실패: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
