import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button-clean";
import { Icon } from "../components/Icon";
import { Processing } from "../components/Processing";
import { ChangeTable } from "../components/ChangeTable";
import { DocumentDiff, type DiffLocation } from "../components/DocumentDiff";
import { ReviewPanel } from "../components/ReviewPanel";
import { go, message, request, ROOT, stamp, versionPath } from "../client";
import type { Finding, Inspection, Standard, Version } from "../types";
import { UploadPage } from "./UploadPage";
import { FindingFilter, findingCategory, findingLabel, matchesFilter } from "../components/FindingFilter";

function FindingItem({
  finding,
  onLocate,
}: {
  finding: Finding;
  onLocate: (anchor: string) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <details className="finding-item">
      <summary>
        <span className="finding-summary">
          <span className="item-title">
            <span className={`finding-dot ${finding.status}`} />
            <strong>{finding.label}</strong>
            <small>
              {findingLabel(finding)}
            </small>
          </span>
          <span className="finding-actual">{finding.actual}</span>
          <span className="finding-expected">要求：{finding.expected}</span>
        </span>
        <Icon name="chevron" size={16} />
      </summary>
      <div className="detail-content">
        <p>{finding.advice}</p>
        {(all ? finding.locations : finding.locations.slice(0, 3)).map(
          (loc) => (
            <blockquote key={loc.id}>
              <small>{loc.location}</small>
              <p>{loc.text}</p>
              <button
                className="locate-document"
                onClick={() => onLocate(loc.id)}
              >
                在文档中查看 ↗
              </button>
            </blockquote>
          ),
        )}
        {finding.locations.length > 3 && (
          <button className="text-button" onClick={() => setAll(!all)}>
            {all ? "收起原文" : "展开其余原文位置"}
          </button>
        )}
        <a
          className="source-link"
          href={finding.source_url}
          target="_blank"
          rel="noreferrer"
        >
          {finding.source} ↗
        </a>
      </div>
    </details>
  );
}

export function ReportPage({
  studentId,
  versionId,
  standard,
  fromRecords,
  onOpenSettings,
  settingsRevision,
}: {
  studentId: string;
  versionId: string;
  standard: Standard;
  fromRecords: boolean;
  onOpenSettings: () => void;
  settingsRevision: number;
}) {
  const [item, setItem] = useState<Version>();
  const [inspection, setInspection] = useState<Inspection>();
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const actionRequest = useRef<AbortController | null>(null);
  useEffect(() => () => actionRequest.current?.abort(), []);
  const [attempt, setAttempt] = useState(0);
  const [type, setType] = useState("");
  const [material, setMaterial] = useState("");
  const [filter, setFilter] = useState("all");
  const [diffLocation, setDiffLocation] = useState<DiffLocation>();
  function jump(id: string) {
    const target = document.getElementById(id);
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  }
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setError("");
    async function poll() {
      try {
        const value = await request<Version>(
          `/students/${studentId}/versions/${versionId}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setItem(value);
        setType((t) => t || value.paper_type);
        setMaterial((t) => t || value.material_type);
        if (!["completed", "failed"].includes(value.status))
          timer = setTimeout(poll, 750);
      } catch (e) {
        if (!controller.signal.aborted) setError(message(e));
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [studentId, versionId, attempt]);
  async function recheck() {
    if (!item || actionRequest.current) return;
    const controller = new AbortController();
    actionRequest.current = controller;
    setBusy(true);
    setActionError("");
    try {
      const params = new URLSearchParams();
      if (material !== item.material_type) params.set("material_type", material);
      if (type !== item.paper_type && standard.paper_types[type])
        params.set("paper_type", type);
      const next = await request<Version | Inspection>(
        versionPath(item) + `/recheck?${params}`,
        { method: "POST", signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if ("version" in next) {
        setInspection(next);
        return;
      }
      go(`/work/${next.student_id}/${next.id}`);
    } catch (e) {
      if (!controller.signal.aborted) setActionError(message(e));
    } finally {
      if (actionRequest.current === controller) actionRequest.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (error)
    return (
      <div className="page">
        <p className="error" role="alert">
          {error}
        </p>
        <Button onClick={() => setAttempt(attempt + 1)}>重新连接</Button>
        <a href="#/records">返回检测记录</a>
      </div>
    );
  if (!item)
    return (
      <div className="loading" role="status">
        正在读取处理结果…
      </div>
    );
  if (busy) return <Processing filename={item.filename} status="reading" />;
  if (inspection)
    return (
      <UploadPage
        standard={standard}
        recheck={inspection}
        onCancel={() => setInspection(undefined)}
      />
    );
  if (item.status === "failed")
    return (
      <div className="page processing-page">
        <h1>处理未完成</h1>
        <p className="error" role="alert">
          {item.error}
        </p>
        <Button loading={busy} onClick={recheck}>
          重新检测
        </Button>
        {actionError && <p role="alert">{actionError}</p>}
        <a href={ROOT + versionPath(item) + "/original"}>下载原稿</a>
      </div>
    );
  if (!item.result || item.status !== "completed")
    return <Processing filename={item.filename} status={item.status} />;
  const result = item.result,
    fixes = result.fixes || [],
    pending = result.findings.filter((f) => f.status !== "pass"),
    passed = result.findings.filter((f) => f.status === "pass");
  const counts = result.statistics || [],
    max = Math.max(1, ...counts.map((r) => r.count)),
    base = ROOT + versionPath(item);
  const visible =
    pending.filter((f) => matchesFilter(f, filter));
  return (
    <div className="page report-page page-enter">
      <div className="report-topline">
        <a href={fromRecords ? "#/records" : "#/"}>
          ← {fromRecords ? "检测记录" : "继续上传"}
        </a>
        <span>
          V{item.number} · {stamp(item.created_at)}
        </span>
      </div>
      <div className="report-title">
        <span className="complete-label">
          <Icon name="check" size={16} />
          处理完成
        </span>
        <h1>{item.title}</h1>
        <div className="paper-meta">
          <span>{item.name}</span>
          <span>{item.student_no}</span>
          <span>{item.identity.values.major}</span>
        </div>
        <p className="filename">{item.filename}</p>
        <div className="report-downloads">
          {result.corrected_sha256 && (
            <a className="button-link primary" href={base + "/corrected"}>
              <Icon name="download" size={17} />
              下载修改后文档
            </a>
          )}
          {result.annotated_sha256 && (
            <a className="button-link" href={base + "/annotated"}>
              <Icon name="download" size={17} />
              下载含批注文档
            </a>
          )}
        </div>
      </div>
      <details className="paper-options">
        <summary>
          <span>
            {standard.material_types[item.material_type]}
            {item.material_type === "thesis"
              ? ` · ${standard.paper_types[item.paper_type]}`
              : ""}
          </span>
          <span>
            更换规范
            <Icon name="chevron" size={14} />
          </span>
        </summary>
        <div className="options-body">
          <label htmlFor="report-material">
            材料规范
            <select
              id="report-material"
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
            >
              {Object.entries(standard.material_types).map(([id, label]) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {material === "thesis" && (
            <label htmlFor="report-paper-type">
              论文类型
              <select
                id="report-paper-type"
                value={standard.paper_types[type] ? type : "unclassified"}
                onChange={(e) => setType(e.target.value)}
              >
                {Object.entries(standard.paper_types).map(([id, label]) => (
                  <option value={id} key={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button variant="secondary" loading={busy} onClick={recheck}>
            按此规范重新处理
          </Button>
        </div>
      </details>
      {actionError && (
        <p className="error" role="alert">
          {actionError}
        </p>
      )}
      {result.rule_version !== standard.version && (
        <div className="legacy-note">
          <span>这份记录使用旧版规范</span>
          <Button variant="secondary" loading={busy} onClick={recheck}>
            按最新规范重新处理
          </Button>
        </div>
      )}
      {result.correction_skipped && (
        <p className="form-note">
          原稿中有尚未处理的修订，请先在 Word 中接受或拒绝修订，再重新上传。
        </p>
      )}
      <div className="result-summary">
        <button
          className="metric fixed"
          onClick={() => {
            setDiffLocation({ mode: "fixed", serial: Date.now() });
            jump("changes");
          }}
        >
          <Icon name="fix" size={21} />
          <span>
            <b>{fixes.length.toLocaleString()}</b>
            <small>处已修改</small>
          </span>
          <Icon name="arrow" size={16} />
        </button>
        <button
          className="metric pending"
          onClick={() => {
            setDiffLocation({ mode: "pending", serial: Date.now() });
            jump(result.corrected_sha256 ? "changes" : "pending");
          }}
        >
          <Icon name="info" size={21} />
          <span>
            <b>{pending.length}</b>
            <small>项待确认</small>
          </span>
          <Icon name="arrow" size={16} />
        </button>
        <button className="metric passed" onClick={() => jump("passed")}>
          <Icon name="check" size={21} />
          <span>
            <b>{passed.length}</b>
            <small>项通过</small>
          </span>
          <Icon name="arrow" size={16} />
        </button>
      </div>
      <section
        className="changes-section"
        id="changes"
        tabIndex={-1}
        aria-labelledby="changes-heading"
      >
        <div className="section-heading">
          <h2 id="changes-heading">文档对照</h2>
          <span className="muted">原稿与修改后</span>
        </div>
        {result.corrected_sha256 ? (
          <DocumentDiff
            key={item.id}
            item={item}
            location={diffLocation}
            onOpenSettings={onOpenSettings}
            settingsRevision={settingsRevision}
          />
        ) : (
          <p className="inline-empty">
            这条记录尚未生成修改稿，重新处理后可以对照查看。
          </p>
        )}
        {fixes.length > 0 && (
          <details className="all-changes">
            <summary>
              全部修改清单 · {fixes.length} 项 <Icon name="chevron" size={16} />
            </summary>
            <ChangeTable fixes={fixes} />
          </details>
        )}
      </section>
      {pending.length > 0 && (
        <section
          className="report-detail"
          id="pending"
          tabIndex={-1}
          aria-labelledby="detail-heading"
        >
          <div className="section-heading">
            <h2 id="detail-heading">后续处理</h2>
            <FindingFilter value={filter} onChange={setFilter} />
          </div>
          <p className="muted">人工判断 {pending.filter((f) => findingCategory(f) === "manual").length} 项 · 检查未完成 {pending.filter((f) => findingCategory(f) === "unavailable").length} 项</p>
          {!result.corrected_sha256 && <ReviewPanel
            item={item}
            onOpenSettings={onOpenSettings}
            settingsRevision={settingsRevision}
          />}
          <div key={filter} className="detail-pane">
            {visible.length ? (
              <div className="finding-list">
                {visible.map((f) => (
                  <FindingItem
                    key={f.key}
                    finding={f}
                    onLocate={(anchor) => {
                      setDiffLocation({
                        key: f.key,
                        anchor,
                        serial: Date.now(),
                      });
                      jump("changes");
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="inline-empty">没有这类待确认项目。</p>
            )}
          </div>
        </section>
      )}
      <details className="report-statistics">
        <summary>
          字数与版本统计 <Icon name="chevron" size={16} />
        </summary>
        <div className="report-statistics-body">
          {counts.length > 0 && (
            <section className="stats-panel">
              <h2>字数分布</h2>
              <p className="stats-total">
                <strong>
                  {counts.reduce((s, r) => s + r.count, 0).toLocaleString()}
                </strong>
                <span>已识别文字</span>
              </p>
              <div className="word-chart">
                {counts.map((row, i) => (
                  <div className="chart-row" key={i}>
                    <span>{row.label}</span>
                    <b>{row.count.toLocaleString()}</b>
                    <div className="chart-track" aria-hidden="true">
                      <div style={{ width: `${(row.count / max) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {result.comparison && (
            <section className="comparison-panel">
              <h3>上传原稿对比 · V{result.comparison.previous_version}</h3>
              <p>
                <b>{result.comparison.resolved.length}</b> 项已解决
              </p>
              <p>
                {result.comparison.new.length} 项新增 ·{" "}
                {result.comparison.remaining.length} 项原稿问题仍存在
              </p>
              {result.comparison.resolved.length > 0 && (
                <details>
                  <summary>
                    查看已解决问题 <Icon name="chevron" size={16} />
                  </summary>
                  <ul>
                    {result.comparison.resolved.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
        </div>
      </details>
      <details className="passed-section" id="passed" tabIndex={-1}>
        <summary>
          <h2>已通过的检查</h2>
          <span>{passed.length} 项</span>
          <Icon name="chevron" size={17} />
        </summary>
        <div className="passed-list">
          {passed.map((f) => (
            <details key={f.key}>
              <summary>
                <Icon name="check" size={15} />
                {f.label}
                <Icon name="chevron" size={14} />
              </summary>
              <p>{f.actual}</p>
            </details>
          ))}
        </div>
      </details>
      <section className="download-section">
        <div className="section-heading">
          <div>
            <h2>下载文档</h2>
            <p>选择需要的版本</p>
          </div>
          <Icon name="download" size={24} />
        </div>
        <div className="download-grid">
          {result.corrected_sha256 ? (
            <a
              className="download-card main-download"
              href={base + "/corrected"}
            >
              <Icon name="file" size={25} />
              <span>
                <strong>修改后文档</strong>
                <small>确定的问题已修改</small>
              </span>
              <Icon name="download" size={20} />
            </a>
          ) : (
            <Button loading={busy} onClick={recheck}>
              生成修改后文档
            </Button>
          )}
          {result.annotated_sha256 ? (
            <a className="download-card" href={base + "/annotated"}>
              <Icon name="file" size={25} />
              <span>
                <strong>含批注文档</strong>
                <small>在修改版中标出存疑位置</small>
              </span>
              <Icon name="download" size={20} />
            </a>
          ) : (
            <Button variant="secondary" loading={busy} onClick={recheck}>
              重新处理并生成批注版
            </Button>
          )}
        </div>
        <div className="download-other">
          <a href={base + "/original"}>原始文档</a>
          <a href={base + "/report"}>检测报告</a>
        </div>
      </section>
      <footer className="report-footer">
        <a href={standard.source_url} target="_blank" rel="noreferrer">
          至诚学院 · 2027 届规范 ↗
        </a>
        <span>{result.rule_version}</span>
      </footer>
    </div>
  );
}
