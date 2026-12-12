import { useEffect, useMemo, useRef, useState } from "react";
import { ROOT, versionPath, message } from "../client";
import type { Fix, Version } from "../types";
import {
  IssuePanel,
  type DiffEntry as Entry,
  type PanelTab,
} from "./IssuePanel";
import { AnimatedDialog } from "./AnimatedDialog";
import { Icon } from "./Icon";
import { useContentFade } from "./useContentFade";
import {
  FRAME_HTML,
  correspondingY,
  markTextChange,
  measure,
  renderPane,
  scalePane,
  type Pane,
} from "./document-preview";
import "./document-diff.css";

export type DiffLocation = {
  key?: string;
  anchor?: string;
  mode?: "fixed" | "pending";
  serial: number;
};
const SIDES = ["original", "corrected"] as const;

function modificationEntries(fixes: Fix[]): Entry[] {
  const groups = new Map<string, Entry>();
  for (const fix of fixes) {
    const anchor =
      fix.anchor ||
      (fix.key.startsWith("page.") ? `s${fix.key.split(":")[1]}` : undefined);
    const id = anchor || fix.key;
    if (!groups.has(id))
      groups.set(id, {
        id,
        anchor,
        label: fix.location,
        location: fix.location,
        fixes: [],
      });
    groups.get(id)!.fixes.push(fix);
  }
  return Array.from(groups.values());
}

export function DocumentDiff({
  item,
  location,
  onOpenSettings,
  settingsRevision,
}: {
  item: Version;
  location?: DiffLocation;
  onOpenSettings: () => void;
  settingsRevision: number;
}) {
  const workspace = useRef<HTMLDivElement>(null);
  const documents = useRef<HTMLDivElement>(null);
  const panelButton = useRef<HTMLButtonElement>(null);
  const [docked, setDocked] = useState(window.innerWidth >= 1200);
  const dockedRef = useRef(docked);
  dockedRef.current = docked;
  const [panelOpen, setPanelOpen] = useState(window.innerWidth >= 1200);
  const [panelTab, setPanelTab] = useState<PanelTab>("current");
  useContentFade(documents, `${docked && panelOpen}`);
  const [extraEntry, setExtraEntry] = useState<Entry>();
  const frames = useRef<(HTMLIFrameElement | null)[]>([]);
  const panes = useRef<Pane[]>([]);
  const sync = useRef(true);
  const zoomRef = useRef("fit");
  const suppressed = useRef(new Map<Window, { x: number; y: number }>());
  const [loaded, setLoaded] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<"fixed" | "pending">("fixed");
  const [selectedId, setSelectedId] = useState("");
  const [synced, setSynced] = useState(true);
  const [zoom, setZoom] = useState("fit");
  const [wide, setWide] = useState(false);
  const [located, setLocated] = useState(true);
  const modified = useMemo(
    () => modificationEntries(item.result?.fixes || []),
    [item.result],
  );
  const pending = useMemo<Entry[]>(
    () =>
      (item.result?.findings || [])
        .filter((f) => f.status !== "pass")
        .flatMap((f) =>
          f.locations.length
            ? f.locations.map((loc) => ({
                id: `${f.key}:${loc.id}`,
                anchor: loc.id,
                label: f.label,
                location: loc.location,
                fixes: [],
                finding: f,
              }))
            : [
                {
                  id: f.key,
                  label: f.label,
                  location: "全文",
                  fixes: [],
                  finding: f,
                },
              ],
        ),
    [item.result],
  );
  const orderedModified = useMemo(() => {
    if (!ready || !panes.current[0]) return modified;
    const pane = panes.current[0];
    const position = (e: Entry) =>
      e.anchor
        ? (pane.anchors.get(e.anchor)?.getBoundingClientRect().top ?? Infinity)
        : Infinity;
    return modified.slice().sort((a, b) => position(a) - position(b));
  }, [modified, ready]);
  const entries = mode === "fixed" ? orderedModified : pending;
  const index = Math.max(
    0,
    entries.findIndex((e) => e.id === selectedId),
  );
  const active = extraEntry || entries[index];
  const base = ROOT + versionPath(item);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width >= 1120;
      if (dockedRef.current && !next) setPanelOpen(false);
      setDocked(next);
    });
    observer.observe(workspace.current!);
    return () => observer.disconnect();
  }, []);
  function pick(entry: Entry, reveal = false) {
    setExtraEntry(undefined);
    setMode(entry.finding ? "pending" : "fixed");
    setSelectedId(entry.id);
    setPanelTab("current");
    setPanelOpen(!(reveal && !docked));
  }
  function locateEvidence(anchor: string) {
    setExtraEntry({
      id: `evidence:${anchor}`,
      anchor,
      label: "复核原文",
      location: `原文 · ${anchor}`,
      fixes: [],
    });
    if (!docked) setPanelOpen(false);
  }

  useEffect(() => {
    if (loaded < 2) return;
    const controller = new AbortController();
    let disposed = false;
    let cleanup = () => {};
    setReady(false);
    setError("");
    async function start() {
      const buffers = await Promise.all(
        SIDES.map(async (side) => {
          const response = await fetch(`${base}/preview/${side}`, {
            signal: controller.signal,
          });
          if (!response.ok) {
            const detail = await response.json().catch(() => null);
            throw new Error(detail?.detail || "文档预览加载失败");
          }
          return response.arrayBuffer();
        }),
      );
      if (disposed) return;
      const rendered = await Promise.all(
        buffers.map((buffer, i) =>
          renderPane(frames.current[i]!, buffer, SIDES[i]),
        ),
      );
      if (disposed) return;
      panes.current = rendered;
      modified.forEach((entry) =>
        rendered.forEach((pane, i) => {
          const node = entry.anchor
            ? pane.anchors.get(entry.anchor)
            : undefined;
          if (node) node.dataset.zcChange = SIDES[i];
        }),
      );
      pending.forEach((entry) =>
        rendered.forEach((pane) => {
          const node = entry.anchor
            ? pane.anchors.get(entry.anchor)
            : undefined;
          if (node) node.dataset.zcPending = "";
        }),
      );
      modified
        .filter((e) => e.fixes.some((f) => f.key.startsWith("text.")))
        .forEach((e) => {
          const left = rendered[0].anchors.get(e.anchor!),
            right = rendered[1].anchors.get(e.anchor!);
          if (left && right) markTextChange(left, right);
        });
      const observers: ResizeObserver[] = [];
      const off: (() => void)[] = [];
      rendered.forEach((pane, i) => {
        const choose = (event: MouseEvent) => {
          if (!pane.win.getSelection()?.isCollapsed) return;
          const node = (event.target as Element).closest?.(
            "[data-zc-change], [data-zc-pending]",
          );
          if (!node) return;
          const matches = (e: Entry) =>
            e.anchor && pane.anchors.get(e.anchor) === node;
          const fixed = modified.find(matches),
            uncertain = pending.find(matches);
          const entry = uncertain || fixed;
          if (entry) {
            setExtraEntry(undefined);
            setMode(entry.finding ? "pending" : "fixed");
            setSelectedId(entry.id);
            setPanelTab("current");
            setPanelOpen(true);
          }
        };
        pane.doc.addEventListener("click", choose);
        off.push(() => pane.doc.removeEventListener("click", choose));
        const resize = () => {
          const before = pane.positions
            .slice()
            .reverse()
            .find((p) => p.y <= pane.win.scrollY + 28);
          scalePane(pane, zoomRef.current);
          const node = before ? pane.anchors.get(before.id) : undefined;
          if (node) {
            const y = Math.min(
              Math.max(
                0,
                node.getBoundingClientRect().top + pane.win.scrollY - 28,
              ),
              Math.max(
                0,
                pane.doc.documentElement.scrollHeight - pane.win.innerHeight,
              ),
            );
            suppressed.current.set(pane.win, { x: 0, y });
            pane.win.scrollTo(0, y);
          }
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(frames.current[i]!);
        observers.push(observer);
        let raf = 0;
        const scroll = () => {
          const ignored = suppressed.current.get(pane.win);
          if (
            ignored &&
            Math.abs(pane.win.scrollY - ignored.y) < 2 &&
            Math.abs(pane.win.scrollX - ignored.x) < 2
          ) {
            suppressed.current.delete(pane.win);
            return;
          }
          if (!sync.current) return;
          cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => {
            const other = rendered[1 - i];
            const y = Math.min(
              correspondingY(pane, other),
              Math.max(
                0,
                other.doc.documentElement.scrollHeight - other.win.innerHeight,
              ),
            );
            const x = Math.min(
              pane.win.scrollX,
              Math.max(
                0,
                other.doc.documentElement.scrollWidth - other.win.innerWidth,
              ),
            );
            suppressed.current.set(other.win, { x, y });
            other.win.scrollTo(x, y);
          });
        };
        pane.win.addEventListener("scroll", scroll, { passive: true });
        off.push(() => {
          pane.win.removeEventListener("scroll", scroll);
          cancelAnimationFrame(raf);
        });
      });
      cleanup = () => {
        observers.forEach((o) => o.disconnect());
        off.forEach((f) => f());
      };
      setReady(true);
    }
    void start().catch((e) => {
      if (!disposed) setError(message(e));
    });
    return () => {
      disposed = true;
      controller.abort();
      cleanup();
      panes.current = [];
    };
  }, [loaded, base, attempt, modified, pending]);

  useEffect(() => {
    if (!location) return;
    setExtraEntry(undefined);
    setPanelOpen(true);
    setPanelTab(
      location.key
        ? "current"
        : location.mode === "pending"
          ? "list"
          : "current",
    );
    if (location.mode) {
      setMode(location.mode);
      setSelectedId("");
    }
    const entry = pending.find(
      (e) => e.finding?.key === location.key && e.anchor === location.anchor,
    );
    if (entry) {
      setMode("pending");
      setSelectedId(entry.id);
    }
  }, [location, pending]);

  useEffect(() => {
    if (!ready) return;
    let found = 0;
    panes.current.forEach((pane) => {
      pane.doc
        .querySelectorAll("[data-zc-active]")
        .forEach((node) => node.removeAttribute("data-zc-active"));
      const node = active?.anchor ? pane.anchors.get(active.anchor) : undefined;
      if (!node) return;
      found++;
      node.dataset.zcActive = "";
      const y = Math.min(
        Math.max(0, node.getBoundingClientRect().top + pane.win.scrollY - 40),
        Math.max(
          0,
          pane.doc.documentElement.scrollHeight - pane.win.innerHeight,
        ),
      );
      suppressed.current.set(pane.win, { x: 0, y });
      pane.win.scrollTo(0, y);
    });
    setLocated(found === 2);
  }, [active, ready, location]);

  function changeZoom(value: string) {
    zoomRef.current = value;
    setZoom(value);
    panes.current.forEach((pane) => {
      const before = pane.positions
        .slice()
        .reverse()
        .find((p) => p.y <= pane.win.scrollY + 28);
      scalePane(pane, value);
      const node = before ? pane.anchors.get(before.id) : undefined;
      if (node) {
        const y = Math.min(
          Math.max(0, node.getBoundingClientRect().top + pane.win.scrollY - 28),
          Math.max(
            0,
            pane.doc.documentElement.scrollHeight - pane.win.innerHeight,
          ),
        );
        suppressed.current.set(pane.win, { x: 0, y });
        pane.win.scrollTo(0, y);
      }
      measure(pane);
    });
  }

  return (
    <div ref={workspace} className={`document-diff${wide ? " diff-wide" : ""}`}>
      <div className="diff-toolbar">
        <div
          className="diff-modes motion-tabs"
          data-active={mode === "fixed" ? "0" : "1"}
          aria-label="对照内容"
        >
          <button
            type="button"
            aria-pressed={mode === "fixed"}
            onClick={() => {
              setMode("fixed");
              setSelectedId("");
              setExtraEntry(undefined);
              setPanelOpen(true);
              setPanelTab("current");
            }}
          >
            修改位置 <span>{modified.length}</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === "pending"}
            onClick={() => {
              setMode("pending");
              setSelectedId("");
              setExtraEntry(undefined);
              setPanelOpen(true);
              setPanelTab("list");
            }}
          >
            待确认{" "}
            <span>
              {item.result?.findings.filter((f) => f.status !== "pass").length}{" "}
              项
            </span>
          </button>
        </div>
        <div className="diff-tools">
          <button
            ref={panelButton}
            type="button"
            className="issue-panel-toggle"
            aria-expanded={panelOpen}
            aria-controls={docked ? "document-issues" : "document-issue-drawer"}
            onClick={() => setPanelOpen(!panelOpen)}
          >
            {panelOpen ? "收起问题" : "问题与修改"}
          </button>
          <label className="diff-sync">
            <input
              type="checkbox"
              role="switch"
              checked={synced}
              onChange={(e) => {
                const value = e.target.checked;
                sync.current = value;
                setSynced(value);
                if (value && panes.current.length === 2) {
                  const [left, right] = panes.current;
                  const y = Math.min(
                    correspondingY(left, right),
                    Math.max(
                      0,
                      right.doc.documentElement.scrollHeight -
                        right.win.innerHeight,
                    ),
                  );
                  suppressed.current.set(right.win, { x: left.win.scrollX, y });
                  right.win.scrollTo(left.win.scrollX, y);
                }
              }}
            />
            同步滚动
          </label>
          <select
            aria-label="文档缩放"
            value={zoom}
            onChange={(e) => changeZoom(e.target.value)}
          >
            <option value="fit">适合宽度</option>
            <option value="0.75">75%</option>
            <option value="1">100%</option>
            <option value="1.25">125%</option>
          </select>
          <button
            className="diff-expand"
            type="button"
            aria-pressed={wide}
            onClick={() => setWide(!wide)}
          >
            {wide ? "收回" : "展开对照"}
          </button>
        </div>
      </div>
      <div className="diff-navigation">
        <button
          type="button"
          aria-label="上一处"
          disabled={!ready || index === 0}
          onClick={() => pick(entries[index - 1])}
        >
          <Icon name="arrow" size={16} />
        </button>
        <select
          aria-label="选择文档中的位置"
          value={active?.id || ""}
          disabled={!entries.length}
          onChange={(e) => {
            const entry = entries.find((item) => item.id === e.target.value);
            if (entry) pick(entry);
          }}
        >
          {extraEntry && (
            <option value={extraEntry.id}>
              复核原文 · {extraEntry.anchor}
            </option>
          )}
          {entries.length ? (
            entries.map((entry, i) => (
              <option key={entry.id} value={entry.id}>
                {i + 1} / {entries.length} · {entry.label}
                {entry.finding ? ` · ${entry.location}` : ""}
              </option>
            ))
          ) : (
            <option value="">
              {mode === "fixed" ? "本次没有自动修改" : "没有待确认项目"}
            </option>
          )}
        </select>
        <button
          type="button"
          aria-label="下一处"
          disabled={!ready || index >= entries.length - 1}
          onClick={() => pick(entries[index + 1])}
        >
          <Icon name="arrow" size={16} />
        </button>
      </div>
      <div
        className={`diff-workspace${docked && panelOpen ? " with-inspector" : ""}`}
      >
        <div
          className="diff-documents"
          ref={documents}
          aria-busy={!ready && !error}
        >
          {SIDES.map((side, i) => (
            <div className={`diff-document ${side}`} key={side}>
              <div className="diff-document-heading">
                <span className="diff-side-dot" />
                {i === 0 ? "原稿" : "修改后"}
              </div>
              <iframe
                ref={(element) => {
                  frames.current[i] = element;
                }}
                title={i === 0 ? "原稿文档" : "修改后文档"}
                sandbox="allow-same-origin"
                srcDoc={FRAME_HTML}
                onLoad={() => setLoaded((count) => count + 1)}
              />
            </div>
          ))}
          {!ready && (
            <div className="diff-loading" role={error ? "alert" : "status"}>
              {error ? (
                <>
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => setAttempt((a) => a + 1)}
                  >
                    重新加载
                  </button>
                </>
              ) : (
                <>
                  <span className="diff-loading-papers" aria-hidden="true">
                    ▤ ▤
                  </span>
                  <p>正在展开两份文档…</p>
                </>
              )}
            </div>
          )}
        </div>
        {docked && (
          <aside
            id="document-issues"
            className="issue-inspector"
            aria-label="问题与修改"
            aria-hidden={!panelOpen}
            inert={!panelOpen}
          >
            <header className="inspector-heading">
              <h3>问题与修改</h3>
              <button
                type="button"
                className="panel-close"
                aria-label="关闭问题面板"
                onClick={() => {
                  setPanelOpen(false);
                  panelButton.current?.focus({ preventScroll: true });
                }}
              >
                ×
              </button>
            </header>
            <IssuePanel
              item={item}
              active={active}
              modified={modified}
              tab={panelTab}
              onTab={setPanelTab}
              onPick={pick}
              onLocate={locateEvidence}
              onOpenSettings={onOpenSettings}
              settingsRevision={settingsRevision}
              located={!ready || located}
            />
          </aside>
        )}
      </div>
      <AnimatedDialog
        open={panelOpen && !docked}
        id="document-issue-drawer"
        className="issue-drawer"
        aria-label="问题与修改"
        onClose={() => setPanelOpen(false)}
        onAfterClose={() => {
          if (!dockedRef.current) {
            if (!document.querySelector(".settings-dialog[open]"))
              panelButton.current?.focus({ preventScroll: true });
          }
        }}
      >
        <header className="inspector-heading">
          <h3>问题与修改</h3>
          <button
            type="button"
            className="panel-close"
            autoFocus
            aria-label="关闭问题面板"
            onClick={() => setPanelOpen(false)}
          >
            ×
          </button>
        </header>
        {!docked && (
          <IssuePanel
            item={item}
            active={active}
            modified={modified}
            tab={panelTab}
            onTab={setPanelTab}
            onPick={pick}
            onLocate={locateEvidence}
            onOpenSettings={() => {
              setPanelOpen(false);
              onOpenSettings();
            }}
            settingsRevision={settingsRevision}
            located={!ready || located}
          />
        )}
      </AnimatedDialog>
      <div className="diff-footnote">
        <span>红色为原稿 · 绿色为修改后 · 金色为待确认</span>
        <span>分页以 Word 为准</span>
      </div>
    </div>
  );
}
