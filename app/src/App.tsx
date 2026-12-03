import { useCallback, useEffect, useMemo, useState } from "react";
import { Banner } from "./components/Banner.tsx";
import { ChatView } from "./components/ChatView.tsx";
import { SettingsPanel } from "./components/SettingsPanel.tsx";
import { DOMAIN } from "./config/domain.ts";
import { checkConnection, type ConnectionResult } from "./lib/api.ts";
import { assertStoreCompatible } from "./lib/search.ts";
import { loadConfig, saveConfig } from "./lib/settings.ts";
import type { ApiConfig, DocStore } from "./lib/types.ts";

export default function App() {
  const [cfg, setCfg] = useState<ApiConfig>(() => loadConfig());
  const [store, setStore] = useState<DocStore | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [conn, setConn] = useState<ConnectionResult | null>(null);
  const [checking, setChecking] = useState(true);

  // 벡터 저장소는 배포 경로(base) 기준으로 한 번 불러온다.
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}moducon-docs.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`moducon-docs.json을 불러오지 못했어요 (HTTP ${r.status}).`);
        return r.json() as Promise<DocStore>;
      })
      .then(setStore)
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  // 질문 임베딩 모델이 문서 벡터를 만든 설정과 같은지 확인한다.
  const compatError = useMemo(() => {
    if (!store) return null;
    try {
      assertStoreCompatible(store, cfg.embedModel);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [store, cfg.embedModel]);
  const storeError = loadError ?? compatError;

  const runCheck = useCallback(async (c: ApiConfig) => {
    setChecking(true);
    setConn(await checkConnection(c));
    setChecking(false);
  }, []);

  // 처음 한 번만 확인한다. 이후에는 설정 적용·재시도 버튼으로 다시 확인한다.
  useEffect(() => {
    void checkConnection(loadConfig()).then((r) => {
      setConn(r);
      setChecking(false);
    });
  }, []);

  const apply = (next: ApiConfig) => {
    setCfg(next);
    saveConfig(next);
    void runCheck(next);
  };

  const ready = !checking && !!conn?.ok && !storeError;
  return (
    <main className="app">
      <header className="app-header">
        <h1>{DOMAIN.name}</h1>
        <p>{DOMAIN.intro}</p>
        <div className="scope">자료 범위: {DOMAIN.sourceScope}. 범위 밖 질문에는 답하지 않아요.</div>
        <div className="status-line">
          <span className={`dot ${checking ? "" : ready ? "ok" : "bad"}`} />
          {checking
            ? "API 서버 연결 확인 중…"
            : ready
              ? `연결됨 · ${cfg.chatModel} · ${cfg.embedModel} · 조문 청크 ${store?.chunks.length ?? 0}개`
              : "사용할 수 없음"}
        </div>
      </header>

      <Banner conn={conn} checking={checking} storeError={storeError} onRetry={() => void runCheck(cfg)} />
      <SettingsPanel cfg={cfg} onApply={apply} defaultOpen={!checking && !conn?.ok} key={String(!checking && !conn?.ok)} />
      <ChatView cfg={cfg} store={store} ready={ready} />
    </main>
  );
}
