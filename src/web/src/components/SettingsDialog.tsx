import { useEffect, useRef, useState } from "react";
import { message, request, ROOT } from "../client";
import { Button } from "./ui/button-clean";
import { Icon } from "./Icon";
import { AnimatedDialog } from "./AnimatedDialog";
import "./settings-dialog.css";

type Settings = {
  references: boolean;
  model_enabled: boolean;
  model: boolean;
  base_url: string;
  model_name: string;
  key_configured: boolean;
  csrf_token: string;
};

export function SettingsDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [config, setConfig] = useState<Settings>();
  const [savedUrl, setSavedUrl] = useState("");
  const [key, setKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState<"save" | "test">();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = open;
    return () => {
      alive.current = false;
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setKey("");
    setClearKey(false);
    setShowKey(false);
    setNotice("");
    setError("");
    request<Settings>("/review-settings", { signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return;
        setConfig(value);
        setSavedUrl(value.base_url);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, [attempt, open]);
  function edit(update: Partial<Settings>) {
    setConfig((current) => current && { ...current, ...update });
    setError("");
    setNotice("");
  }
  async function submit(kind: "save" | "test") {
    if (!config || busy) return;
    setBusy(kind);
    setError("");
    setNotice("");
    const body = {
      references: config.references,
      model_enabled: config.model_enabled,
      base_url: config.base_url,
      model_name: config.model_name,
      api_key: key.trim() || null,
      clear_key: clearKey,
    };
    try {
      const result = await request<Settings & { message?: string }>(
        `/review-settings${kind === "test" ? "/test" : ""}`,
        {
          method: kind === "save" ? "PUT" : "POST",
          headers: {
            "Content-Type": "application/json",
            "X-FZZC-PaperFormat-Settings": config.csrf_token,
          },
          body: JSON.stringify(body),
        },
      );
      if (kind === "save") onSaved();
      if (!alive.current) return;
      if (kind === "save") {
        setConfig(result);
        setSavedUrl(result.base_url);
        setKey("");
        setClearKey(false);
        setShowKey(false);
        setNotice("已保存");
      } else setNotice(result.message || "连接正常");
    } catch (e) {
      if (alive.current) {
        setError(message(e));
        requestAnimationFrame(() => feedback.current?.focus());
      }
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <AnimatedDialog
      dialogRef={dialog}
      open={open}
      className="settings-dialog"
      aria-labelledby="settings-title"
      onClose={onClose}
      onAfterClose={() => {
        if (document.activeElement === document.body)
          document
            .querySelector<HTMLButtonElement>(".site-settings")
            ?.focus({ preventScroll: true });
      }}
    >
      <header className="settings-heading">
        <h2 id="settings-title">复核设置</h2>
        <button
          type="button"
          className="panel-close"
          aria-label="关闭设置"
          autoFocus
          onClick={onClose}
        >
          ×
        </button>
      </header>
      {!config ? (
        <div className="settings-loading">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <Button onClick={() => setAttempt((a) => a + 1)}>重新加载</Button>
            </>
          ) : (
            <p role="status">正在读取设置…</p>
          )}
        </div>
      ) : (
        <form
          action={ROOT + "/review-settings"}
          method="post"
          onSubmit={(e) => {
            e.preventDefault();
            void submit("save");
          }}
        >
          <div className="settings-body">
            <fieldset disabled={!!busy}>
              <legend>文献查证</legend>
              <label className="settings-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  name="references"
                  checked={config.references}
                  onChange={(e) => edit({ references: e.target.checked })}
                />
                <span>启用 Crossref 查证</span>
              </label>
              <p className="settings-help">
                在文档中手动开始，查询参考文献的出版信息，无需密钥。
              </p>
            </fieldset>
            <fieldset disabled={!!busy}>
              <legend>模型复核</legend>
              <label className="settings-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  name="model_enabled"
                  checked={config.model_enabled}
                  onChange={(e) => edit({ model_enabled: e.target.checked })}
                />
                <span>启用模型复核</span>
              </label>
              <div className="settings-field">
                <label htmlFor="review-base">接口地址</label>
                <input
                  id="review-base"
                  name="base_url"
                  type="url"
                  placeholder="https://api.example.com/v1"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required={config.model_enabled}
                  maxLength={2048}
                  value={config.base_url}
                  onChange={(e) => edit({ base_url: e.target.value })}
                />
                <small>兼容 OpenAI Chat Completions 的接口基址。</small>
              </div>
              <div className="settings-field">
                <label htmlFor="review-model">模型名称</label>
                <input
                  id="review-model"
                  name="model_name"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required={config.model_enabled}
                  maxLength={200}
                  placeholder="填写服务商提供的模型名"
                  value={config.model_name}
                  onChange={(e) => edit({ model_name: e.target.value })}
                />
              </div>
              <div className="settings-field">
                <label htmlFor="review-key">
                  API Key{" "}
                  {config.key_configured && (
                    <span className="saved-key">已配置</span>
                  )}
                </label>
                <div className="settings-secret">
                  <input
                    id="review-key"
                    name="api_key"
                    type={showKey ? "text" : "password"}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={8192}
                    value={key}
                    placeholder={
                      config.key_configured
                        ? "留空保留现有密钥"
                        : "本机服务可以留空"
                    }
                    disabled={clearKey}
                    onChange={(e) => {
                      setKey(e.target.value);
                      setError("");
                      setNotice("");
                    }}
                  />
                  <button
                    type="button"
                    aria-pressed={showKey}
                    onClick={() => setShowKey(!showKey)}
                  >
                    {showKey ? "隐藏" : "显示"}
                  </button>
                </div>
                {config.key_configured && (
                  <label className="settings-toggle settings-clear">
                    <input
                      name="clear_key"
                      type="checkbox"
                      checked={clearKey}
                      onChange={(e) => {
                        setClearKey(e.target.checked);
                        setKey("");
                        setError("");
                        setNotice("");
                      }}
                    />
                    <span>清除已保存密钥</span>
                  </label>
                )}
                {config.key_configured &&
                  config.base_url !== savedUrl &&
                  !key &&
                  !clearKey && <small>更换地址后请重新填写密钥。</small>}
              </div>
            </fieldset>
            <p className="settings-help">
              密钥仅保存在本机服务端。测试连接只读取模型列表，不发送文稿。
            </p>
            {error && (
              <p className="error" role="alert" tabIndex={-1} ref={feedback}>
                {error}
              </p>
            )}
          </div>
          <footer className="settings-actions">
            <p className="settings-notice" role="status">
              {notice && <Icon name="check" size={17} />}
              {notice}
            </p>
            <Button
              variant="secondary"
              loading={busy === "test"}
              disabled={!!busy || !config.model_enabled}
              onClick={() => {
                if (dialog.current?.querySelector("form")?.reportValidity())
                  void submit("test");
              }}
            >
              测试连接
            </Button>
            <Button type="submit" loading={busy === "save"} disabled={!!busy}>
              保存设置
            </Button>
          </footer>
        </form>
      )}
    </AnimatedDialog>
  );
}
