// 사용법: node scripts/export-chunks.ts
// study-class DB에서 PRD.md 4장의 조문(법 15개 + 연결된 시행령 19개)을 읽기 전용으로 꺼내
// 5장 규칙대로 나눈 뒤 public/chunks.json에 쓴다.
// 접속: `docker exec`로 컨테이너 안의 psql을 쓰므로 비밀번호가 필요 없다.
// 환경 변수: STUDY_DB_CONTAINER(기본 study-class-db-1), STUDY_DB_NAME(기본 my_study_cafe), STUDY_DB_USER(기본 studycafe)
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { buildChunks, validateChunks, type SourceArticle } from "../src/lib/chunks.ts";

const LAW_DOC_ID = 1; // 개인정보 보호법 (법률 제21445호, 시행 2026-09-11)
const DECREE_DOC_ID = 3; // 개인정보 보호법 시행령 (대통령령 제36671호, 시행 2026-09-11)
const CORE_LAW_KEYS = ["2", "3", "15", "17", "18", "21", "22", "23", "24", "24의2", "26", "29", "30", "34", "35"];
const EXPECTED = { law: 15, decree: 19 };

const container = process.env.STUDY_DB_CONTAINER ?? "study-class-db-1";
const db = process.env.STUDY_DB_NAME ?? "my_study_cafe";
const user = process.env.STUDY_DB_USER ?? "studycafe";

const keys = CORE_LAW_KEYS.map((k) => `'${k}'`).join(",");
const sql = `
with core as (
  select * from articles where document_id = ${LAW_DOC_ID} and article_key in (${keys})
), linked as (
  select distinct t.* from core c
  join article_links l on l.from_article_id = c.id or l.to_article_id = c.id
  join articles t on t.id = case when l.from_article_id = c.id then l.to_article_id else l.from_article_id end
  where t.document_id = ${DECREE_DOC_ID}
)
select coalesce(json_agg(json_build_object('kind', kind, 'key', article_key, 'title', title, 'body', body) order by ord, sort_order), '[]')
from (
  select 'law' as kind, 1 as ord, article_key, title, body, sort_order from core
  union all
  select 'decree', 2, article_key, title, body, sort_order from linked
) x;`;

const out = execFileSync(
  "docker",
  ["exec", "-e", "PGOPTIONS=-c default_transaction_read_only=on", container, "psql", "-U", user, "-d", db, "-At", "-c", sql],
  { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
);
const articles = JSON.parse(out) as SourceArticle[];

const count = { law: articles.filter((a) => a.kind === "law").length, decree: articles.filter((a) => a.kind === "decree").length };
if (count.law !== EXPECTED.law || count.decree !== EXPECTED.decree) {
  console.error(`✗ 조문 수가 PRD와 다릅니다: 법 ${count.law}개(기대 ${EXPECTED.law}), 시행령 ${count.decree}개(기대 ${EXPECTED.decree})`);
  process.exit(1);
}
const empty = articles.filter((a) => !a.body?.trim());
if (empty.length) {
  console.error(`✗ 본문이 빈 조문: ${empty.map((a) => `${a.kind} ${a.key}`).join(", ")}`);
  process.exit(1);
}

const chunks = buildChunks(articles);
const { errors } = validateChunks(chunks);
if (errors.length) {
  console.error(`✗ 검증 오류 ${errors.length}개\n${errors.join("\n")}`);
  process.exit(1);
}

const path = new URL("../public/chunks.json", import.meta.url);
writeFileSync(path, JSON.stringify(chunks, null, 2) + "\n");

const lens = chunks.map((c) => c.text.length).sort((a, b) => a - b);
const lawChunks = chunks.filter((c) => c.section.startsWith("법 ")).length;
console.log(`✓ 조문: 법 ${count.law}개, 시행령 ${count.decree}개`);
console.log(`✓ 청크: ${chunks.length}개 (법 ${lawChunks}, 시행령 ${chunks.length - lawChunks})`);
console.log(`  길이: 최소 ${lens[0]}자, 중간 ${lens[Math.floor(lens.length / 2)]}자, 최대 ${lens[lens.length - 1]}자`);
console.log(`  저장: public/chunks.json`);
