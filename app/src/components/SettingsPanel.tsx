import { useState } from "react";
import type { ApiConfig } from "../lib/types.ts";

type Props = { cfg: ApiConfig; onApply: (cfg: ApiConfig) => void; defaultOpen: boolean };

/** 주소(/v1까지)·키·답변 모델·임베딩 모델 입력. 키는 저장하지 않는다. */
export function SettingsPanel({ cfg, onApply, defaultOpen }: Props) {
  const [draft, setDraft] = useState(cfg);
  const field = (key: keyof ApiConfig, label: string, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        value={draft[key]}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <details className="card settings" open={defaultOpen}>
      <summary>API 서버 설정</summary>
      <div className="settings-grid">
        {field("baseUrl", "주소 (/v1까지)")}
        {field("apiKey", "키 (Ollama는 아무 값)", "password")}
        {field("chatModel", "답변·판정 모델")}
        {field("embedModel", "임베딩 모델")}
      </div>
      <div className="settings-actions">
        <button className="btn primary" onClick={() => onApply({ ...draft, baseUrl: draft.baseUrl.trim() })}>
          적용하고 연결 확인
        </button>
        <span>주소와 모델명만 이 브라우저에 저장돼요. 키는 저장하지 않아요.</span>
      </div>
    </details>
  );
}
