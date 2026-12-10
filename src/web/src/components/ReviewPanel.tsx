import { useEffect, useState } from "react";
import { message, request, stamp, versionPath } from "../client";
import type { Version } from "../types";
import { Button } from "./ui/button-clean";

type Kind = "references" | "model";
type Config = {
  references: boolean;
  model: boolean;
  model_name: string;
  destination: string;
};
type Reference = {
  block_id: string;
  original: string;
  status: "doi_found" | "candidates" | "not_found" | "unavailable";
  records: {
    doi: string;
    title: string;
    authors: string[];
    years: number[];
    type: string;
    journal: string;
    url: string;
    source: string;
  }[];
};
type Advice = {
  check_id: string;
  label: string;
  verdict: "issue" | "uncertain" | "looks_consistent";
  summary: string;
  source: string;
  evidence: { block_id: string; quote: string; location?: string }[];
};
type Review = {
  id: string;
  kind: Kind;
  status: string;
  created_at: string;
  error: string | null;
  result: {
    items: Reference[] | Advice[];
    total?: number;
    checked?: number;
    remaining?: number;
    rejected?: number;
    unanswered?: string[];
    note?: string;
  } | null;
};
const names = { references: "文献查证", model: "模型复核" };
const referenceStatus = {
  doi_found: "DOI 已找到 · 核对信息",
  candidates: "候选文献 · 尚未匹配",
  not_found: "未查到",
  unavailable: "查询未完成",
};
const adviceStatus = {
  issue: "模型提示有问题",
  uncertain: "模型也无法确定",
  looks_consistent: "模型未发现明显问题",
};
const publicationTypes: Record<string, string> = {
  "journal-article": "期刊文章",
  "proceedings-article": "会议论文",
  dissertation: "学位论文",
  book: "图书",
  "book-chapter": "图书章节",
  "posted-content": "预印本或发布稿",
};

function ReviewResult({
  review,
  onLocate,
}: {
  review: Review;
  onLocate?: (anchor: string) => void;
}) {
  if (["queued", "running"].includes(review.status))
    return (
      <p role="status" className="review-status">
        {names[review.kind]}中…
      </p>
    );
  if (review.status === "failed")
    return (
      <p className="error" role="alert">
        {review.error}
      </p>
    );
  if (!review.result) return null;
  const result = review.result;
  return (
    <div className="review-result">
      <p className="review-stamp">
        {names[review.kind]} · {stamp(review.created_at)}
      </p>
      {review.kind === "references" ? (
        <>
          <p className="review-note">
            查到记录后仍需核对题名、作者和年份；未查到不代表文献不存在。
          </p>
          {(result.items as Reference[]).map((row) => (
            <article className="evidence-item" key={row.block_id}>
              <span className="evidence-status">
                {referenceStatus[row.status]}
              </span>
              <p className="reference-original">{row.original}</p>
              {onLocate && (
                <button
                  type="button"
                  className="locate-document"
                  onClick={() => onLocate(row.block_id)}
                >
                  定位原文 ↗
                </button>
              )}
              {row.records.map((record) => (
                <div className="reference-record" key={record.doi}>
                  <a href={record.url} target="_blank" rel="noreferrer">
                    {record.title || record.doi} ↗
                  </a>
                  <p>{record.authors.join("、") || "作者未提供"}</p>
                  <p>
                    {record.years.join(" / ") || "年份未提供"} ·{" "}
                    {publicationTypes[record.type] || record.type} ·{" "}
                    {record.journal}
                  </p>
                  <small>
                    {record.source} · {record.doi}
                  </small>
                </div>
              ))}
            </article>
          ))}
          <p className="review-note">
            已查询 {result.checked} / {result.total} 条
            {result.remaining ? `，还有 ${result.remaining} 条未查询` : ""}。
          </p>
        </>
      ) : (
        <>
          <p className="review-note">
            以下为模型建议，仍需你确认。未写入下载文档。
          </p>
          {(result.items as Advice[]).map((row) => (
            <article className="evidence-item" key={row.check_id}>
              <div className="evidence-heading">
                <h3>{row.label}</h3>
                <span className="evidence-status">
                  {adviceStatus[row.verdict]}
                </span>
              </div>
              <p>{row.summary}</p>
              {row.evidence.map((quote, i) => (
                <blockquote key={i}>
                  <small>{quote.location || `原文 · ${quote.block_id}`}</small>
                  <p>{quote.quote}</p>
                  {onLocate && (
                    <button
                      type="button"
                      className="locate-document"
                      onClick={() => onLocate(quote.block_id)}
                    >
                      定位原文 ↗
                    </button>
                  )}
                </blockquote>
              ))}
              <small className="muted">{row.source}</small>
            </article>
          ))}
          {!!result.rejected && (
            <p className="review-note">
              {result.rejected} 项建议的原文依据未通过核对，未采用。
            </p>
          )}
          {!!result.unanswered?.length && (
            <p className="review-note">
              尚无有效建议：{result.unanswered.join("、")}。
            </p>
          )}
          {result.note && <p className="review-note">{result.note}</p>}
        </>
      )}
    </div>
  );
}

export function ReviewPanel({
  item,
  onOpenSettings,
  settingsRevision = 0,
  onLocate,
}: {
  item: Version;
  onOpenSettings: () => void;
  settingsRevision?: number;
  onLocate?: (anchor: string) => void;
}) {
  const [config, setConfig] = useState<Config>();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState<Kind>();
  const [refresh, setRefresh] = useState(0);
  const path = versionPath(item) + "/reviews";
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const [nextConfig, nextReviews] = await Promise.all([
          request<Config>("/review-config", { signal: controller.signal }),
          request<Review[]>(path, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;
        setConfig(nextConfig);
        setReviews(nextReviews);
        setError("");
        if (nextReviews.some((r) => ["queued", "running"].includes(r.status)))
          timer = setTimeout(poll, 1800);
      } catch (e) {
        if (!controller.signal.aborted) setError(message(e));
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, refresh, settingsRevision]);
  async function start(kind: Kind) {
    if (starting) return;
    setStarting(kind);
    setError("");
    try {
      await request(path + "/" + kind, {
        method: "POST",
        headers: { "X-FZZC-PaperFormat-Review": "1" },
      });
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setStarting(undefined);
    }
  }
  return (
    <section className="review-panel" aria-label="辅助复核">
      <div className="review-tools">
        {(["references", "model"] as const).map((kind) => {
          const latest = reviews.find((r) => r.kind === kind);
          const running =
            starting === kind ||
            (!!latest && ["queued", "running"].includes(latest.status));
          return (
            <div className="review-tool" key={kind}>
              <div>
                <h3>{names[kind]}</h3>
                <p>
                  {kind === "references"
                    ? "核对文献的出版信息"
                    : "复核摘要对应与表格节选"}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={!config || !!starting || running}
                loading={running}
                onClick={() =>
                  config?.[kind] ? void start(kind) : onOpenSettings()
                }
              >
                {running
                  ? "正在复核"
                  : !config
                    ? "读取配置…"
                    : !config[kind]
                      ? "去设置"
                      : latest
                        ? "重新复核"
                        : "开始复核"}
              </Button>
            </div>
          );
        })}
      </div>
      {config?.references && (
        <p className="review-note">文献查证会将参考文献条目发至 Crossref。</p>
      )}
      {config?.model && (
        <p className="review-note">
          模型复核会将摘要或表格节选发至 {config.destination}（
          {config.model_name}）。
        </p>
      )}
      <button
        type="button"
        className="text-button review-settings-link"
        onClick={onOpenSettings}
      >
        复核设置
      </button>
      {error && (
        <div role="alert" className="error">
          {error}
          <button
            className="text-button"
            onClick={() => setRefresh((n) => n + 1)}
          >
            重新连接
          </button>
        </div>
      )}
      {(["references", "model"] as const).map((kind) => {
        const latest = reviews.find((r) => r.kind === kind);
        return latest ? (
          <ReviewResult key={latest.id} review={latest} onLocate={onLocate} />
        ) : null;
      })}
    </section>
  );
}
