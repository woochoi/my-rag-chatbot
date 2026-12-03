import { httpErrorMessage, type ConnectionResult } from "../lib/api.ts";

type Props = {
  conn: ConnectionResult | null;
  checking: boolean;
  storeError: string | null;
  onRetry: () => void;
};

const STATUS: Record<NonNullable<ConnectionResult["error"]>, number> = { network: 0, auth: 401, notfound: 404, server: 500 };

/** 연결 실패(네트워크·401·404·5xx), 모델 없음, 벡터 파일 문제를 각각 다른 문구로 보여 준다. */
export function Banner({ conn, checking, storeError, onRetry }: Props) {
  if (storeError) {
    return (
      <div className="banner error" role="alert">
        <p>{storeError}</p>
      </div>
    );
  }
  if (!conn || checking) return null;
  if (conn.error) {
    return (
      <div className="banner error" role="alert">
        <p>
          <strong>API 서버에 연결하지 못했어요.</strong> {httpErrorMessage(STATUS[conn.error])}
        </p>
        <button className="btn" onClick={onRetry}>재시도</button>
      </div>
    );
  }
  if (conn.missing.length) {
    return (
      <div className="banner warn" role="alert">
        <p>
          <strong>모델이 없어요: {conn.missing.join(", ")}</strong>
          <br />
          터미널에서 {conn.missing.map((m) => <code key={m}>ollama pull {m} </code>)}을 실행한 뒤 재시도하세요. 서버에 있는 모델: {conn.models.join(", ") || "없음"}
        </p>
        <button className="btn" onClick={onRetry}>재시도</button>
      </div>
    );
  }
  return null;
}
