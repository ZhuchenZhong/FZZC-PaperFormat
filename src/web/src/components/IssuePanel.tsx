import { useEffect, useRef, useState } from "react";
import type { Finding, Fix, Version } from "../types";
import { changeValue } from "./ChangeTable";
import { ReviewPanel } from "./ReviewPanel";
import { useContentFade } from "./useContentFade";
import { FindingFilter, findingLabel, matchesFilter } from "./FindingFilter";

export type DiffEntry = {
  id: string;
  anchor?: string;
  label: string;
  location: string;
  fixes: Fix[];
  finding?: Finding;
};
export type PanelTab = "current" | "list" | "review";

function FindingDetail({
  finding,
  anchor,
  onPick,
}: {
  finding: Finding;
  anchor?: string;
  onPick: (entry: DiffEntry, reveal?: boolean) => void;
}) {
  const location =
    finding.locations.find((l) => l.id === anchor) || finding.locations[0];
  const pick = (id: string, reveal = false) => {
    const loc = finding.locations.find((l) => l.id === id);
    onPick(
      {
        id: `${finding.key}:${id}`,
        anchor: loc?.id,
        label: finding.label,
        location: loc?.location || "全文",
        fixes: [],
        finding,
      },
      reveal,
    );
  };
  return (
    <article className="inspector-finding">
      <div className="inspector-title">
        <span className={`finding-dot ${finding.status}`} />
        <h3>{finding.label}</h3>
        <span className="inspector-status">
          {findingLabel(finding)}
        </span>
      </div>
      <p>{finding.actual}</p>
      <div className="inspector-rule">
        <small>规范要求</small>
        <p>{finding.expected}</p>
      </div>
      <p className="inspector-advice">{finding.advice}</p>
      {location ? (
        <div className="inspector-location">
          {finding.locations.length > 1 ? (
            <select
              aria-label={`${finding.label}的原文位置`}
              value={location.id}
              onChange={(e) => pick(e.target.value)}
            >
              {finding.locations.map((loc, i) => (
                <option key={loc.id} value={loc.id}>
                  {i + 1} / {finding.locations.length} · {loc.location}
                </option>
              ))}
            </select>
          ) : (
            <small>{location.location}</small>
          )}
          <blockquote>{location.text}</blockquote>
          <button
            type="button"
            className="text-button"
            onClick={() => pick(location.id, true)}
          >
            查看这处原文 ↗
          </button>
        </div>
      ) : (
        <p className="inspector-global">全文核对</p>
      )}
      <a
        className="source-link"
        href={finding.source_url}
        target="_blank"
        rel="noreferrer"
      >
        {finding.source} ↗
      </a>
    </article>
  );
}

export function IssuePanel({
  item,
  active,
  modified,
  tab,
  onTab,
  onPick,
  onLocate,
  onOpenSettings,
  settingsRevision,
  located,
}: {
  item: Version;
  active?: DiffEntry;
  modified: DiffEntry[];
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  onPick: (entry: DiffEntry, reveal?: boolean) => void;
  onLocate: (anchor: string) => void;
  onOpenSettings: () => void;
  settingsRevision: number;
  located: boolean;
}) {
  const [filter, setFilter] = useState("all");
  const scroll = useRef<HTMLDivElement>(null);
  useContentFade(scroll, `${tab}:${active?.id}`);
  const pending = (item.result?.findings || []).filter(
    (f) => f.status !== "pass",
  );
  const related = pending.filter(
    (f) =>
      f.key === active?.finding?.key ||
      (active?.anchor && f.locations.some((l) => l.id === active.anchor)),
  );
  const changes =
    modified.find((e) => e.anchor && e.anchor === active?.anchor)?.fixes ||
    active?.fixes ||
    [];
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
  }, [active?.id, tab]);
  return (
    <>
      <div
        className="inspector-tabs motion-tabs"
        data-active={tab === "current" ? "0" : tab === "list" ? "1" : "2"}
        aria-label="问题面板内容"
      >
        <button
          type="button"
          aria-pressed={tab === "current"}
          onClick={() => onTab("current")}
        >
          当前位置
        </button>
        <button
          type="button"
          aria-pressed={tab === "list"}
          onClick={() => onTab("list")}
        >
          问题清单 <span>{pending.length}</span>
        </button>
        <button
          type="button"
          aria-pressed={tab === "review"}
          onClick={() => onTab("review")}
        >
          辅助复核
        </button>
      </div>
      <div className="inspector-scroll" ref={scroll}>
        {tab === "current" && (
          <>
            {active ? (
              <>
                <p className="inspector-place">{active.location}</p>
                {!located && active.anchor && (
                  <p className="inspector-global">
                    该处暂时无法在预览中定位，原文如下。
                  </p>
                )}
                {related.map((f) => (
                  <FindingDetail
                    key={f.key}
                    finding={f}
                    anchor={active.anchor}
                    onPick={onPick}
                  />
                ))}
                {changes.length > 0 && (
                  <section className="inspector-changes">
                    <h3>
                      已修改 <span>{changes.length} 项</span>
                    </h3>
                    <div className="inspector-values">
                      {changes.map((fix) => (
                        <div key={fix.key}>
                          <strong>{fix.label}</strong>
                          <div>
                            <span>原稿</span>
                            <del>{changeValue(fix.before, fix.label)}</del>
                          </div>
                          <div>
                            <span>修改后</span>
                            <ins>{changeValue(fix.after, fix.label)}</ins>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {!related.length && !changes.length && (
                  <p className="inspector-global">已定位到复核原文。</p>
                )}
              </>
            ) : (
              <p className="inspector-global">
                点击文档中的标记查看详情，或从问题清单选择。
              </p>
            )}
          </>
        )}
        {tab === "list" && (
          <>
            <FindingFilter value={filter} onChange={setFilter} />
            <div className="inspector-list">
              {pending
                .filter((f) => matchesFilter(f, filter))
                .map((f) => (
                  <button
                    type="button"
                    key={f.key}
                    onClick={() => {
                      const loc = f.locations[0];
                      onPick({
                        id: loc ? `${f.key}:${loc.id}` : f.key,
                        anchor: loc?.id,
                        label: f.label,
                        location: loc?.location || "全文",
                        fixes: [],
                        finding: f,
                      });
                    }}
                  >
                    <span className={`finding-dot ${f.status}`} />
                    <span>
                      <strong>{f.label}</strong>
                      <small>{findingLabel(f)} · {f.actual}</small>
                    </span>
                    <span className="inspector-list-count">
                      {f.locations.length ? `${f.locations.length} 处` : "全文"}
                    </span>
                  </button>
                ))}
            </div>
            {!pending.filter((f) => matchesFilter(f, filter))
              .length && (
              <p className="inspector-global">没有这类待确认项目。</p>
            )}
          </>
        )}
        <div hidden={tab !== "review"}>
          <ReviewPanel
            item={item}
            onOpenSettings={onOpenSettings}
            settingsRevision={settingsRevision}
            onLocate={onLocate}
          />
        </div>
      </div>
    </>
  );
}
