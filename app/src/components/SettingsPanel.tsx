import { useState } from "react";
import { DEFAULT_CONFIG, isRemoteDefault, resetToDefaults } from "../lib/settings.ts";
import type { ApiConfig } from "../lib/types.ts";

type Props = { cfg: ApiConfig; onApply: (cfg: ApiConfig) => void; defaultOpen: boolean };

const remote = isRemoteDefault(DEFAULT_CONFIG);

/** 주소(/v1까지)·키·답변 모델·임베딩 모델 입력. 키는 저장하지 않는다. */
export function SettingsPanel({ cfg, onApply, defaultOpen }: Props) {
  const [draft, setDraft] = useState(cfg);
  const field = (key: keyof ApiConfig, label: string, type = "text", placeholder?: string) => (
    <label>
      {label}
      <input
        type={type}
        value={draft[key]}
        placeholder={placeholder}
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
        {remote
          ? field("apiKey", "키 (운영자에게 받은 키)", "password", "운영자에게 받은 키를 넣으세요")
          : field("apiKey", "키 (Ollama는 아무 값)", "password")}
        {field("chatModel", "답변·판정 모델")}
        {field("embedModel", "임베딩 모델")}
      </div>
      <div className="settings-actions">
        <button className="btn primary" onClick={() => onApply({ ...draft, baseUrl: draft.baseUrl.trim(), apiKey: draft.apiKey.trim() })}>
          적용하고 연결 확인
        </button>
        <button className="btn" onClick={() => setDraft(resetToDefaults(draft, DEFAULT_CONFIG))}>
          기본값으로
        </button>
        <span>주소와 모델명만 이 브라우저에 저장돼요. 키는 저장하지 않아서 새로고침하면 다시 넣어야 해요.</span>
      </div>
    </details>
  );
}
