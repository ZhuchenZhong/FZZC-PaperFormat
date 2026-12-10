import { useEffect, useState } from "react";
import { request, message } from "./client";
import type { Standard } from "./types";
import { UploadPage } from "./pages/UploadPage";
import { RecordsPage } from "./pages/RecordsPage";
import { ReportPage } from "./pages/ReportPage";
import { SettingsDialog } from "./components/SettingsDialog";

export function App() {
  const [route, setRoute] = useState(location.hash.slice(1) || "/");
  const [standard, setStandard] = useState<Standard>();
  const [error, setError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsRevision, setSettingsRevision] = useState(0);
  useEffect(() => {
    const page = /^\/(work|records)\//.test(route)
      ? "处理结果"
      : route.startsWith("/records")
        ? "检测记录"
        : "上传文档";
    document.title = `${page} · 至诚论文格式助手`;
  }, [route]);
  useEffect(() => {
    const controller = new AbortController();
    request<Standard>("/standard", { signal: controller.signal })
      .then(setStandard)
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    const change = () => {
      setRoute(location.hash.slice(1) || "/");
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    window.addEventListener("hashchange", change);
    return () => {
      controller.abort();
      window.removeEventListener("hashchange", change);
    };
  }, []);
  const match = /^\/(work|records)\/([a-f0-9]{32})\/([a-f0-9]{32})$/.exec(
    route,
  );
  const records = route.startsWith("/records");
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        跳到正文
      </a>
      <header className="site-header">
        <a className="brand" href="#/" aria-label="至诚论文格式助手首页">
          <img
            src="/app-mark.svg"
            alt=""
            width="42"
            height="42"
          />
          <span>至诚论文格式助手</span>
        </a>
        <nav aria-label="主导航">
          <a href="#/" aria-current={!records ? "page" : undefined}>
            文档检测
          </a>
          <a href="#/records" aria-current={records ? "page" : undefined}>
            检测记录
          </a>
          <button
            type="button"
            className="site-settings"
            onClick={() => setSettingsOpen(true)}
          >
            设置
          </button>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        {error && (
          <p className="error" role="alert">
            {error} <a href="">重新连接</a>
          </p>
        )}
        {standard &&
          (match ? (
            <ReportPage
              key={match[3]}
              studentId={match[2]}
              versionId={match[3]}
              standard={standard}
              fromRecords={records}
              onOpenSettings={() => setSettingsOpen(true)}
              settingsRevision={settingsRevision}
            />
          ) : records ? (
            <RecordsPage standard={standard} />
          ) : (
            <UploadPage standard={standard} />
          ))}
        {!standard && !error && (
          <p className="loading" role="status">
            正在连接…
          </p>
        )}
      </main>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => setSettingsRevision((r) => r + 1)}
      />
    </>
  );
}
