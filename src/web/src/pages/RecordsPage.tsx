import { useEffect, useRef, useState } from "react";
import { message, request, stamp, ROOT } from "../client";
import { Icon } from "../components/Icon";
import { useContentFade } from "../components/useContentFade";
import type { Standard, Student, Version } from "../types";

export function RecordsPage({ standard }: { standard: Standard }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [selected, setSelected] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [material, setMaterial] = useState("");
  const [attempt, setAttempt] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  useContentFade(grid, material);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setLoading(true);
    request<Student[]>("/students", { signal: controller.signal })
      .then((items) => {
        if (controller.signal.aborted) return;
        setStudents(items);
        const remembered = sessionStorage.getItem("recordStudent");
        setSelected(
          items.find((s) => s.id === remembered)?.id || items[0]?.id || "",
        );
        if (!items.length) setLoading(false);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(message(e));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    sessionStorage.setItem("recordStudent", selected);
    setLoading(true);
    setError("");
    setVersions([]);
    setMaterial("");
    setQuery("");
    async function refresh() {
      try {
        const items = await request<Version[]>(`/students/${selected}/versions`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setVersions(items);
        setLoading(false);
        if (items.some((v) => !["completed", "failed"].includes(v.status)))
          timer = setTimeout(refresh, 1500);
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(message(e));
          setLoading(false);
        }
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [selected, attempt]);
  const groups = new Map<string, Version[]>();
  versions.forEach((v) =>
    groups.set(v.paper_id, [...(groups.get(v.paper_id) || []), v]),
  );
  const visible = Array.from(groups.values()).filter(
    (items) =>
      (!material || items[0].material_type === material) &&
      items.some((v) =>
        `${v.title} ${v.filename}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
  );
  const types = Array.from(new Set(versions.map((v) => v.material_type)));
  const link = (v: Version) => `#/records/${selected}/${v.id}`;
  return (
    <div className="page records-page page-enter">
      <div className="page-heading">
        <div>
          <p className="eyebrow">我的文档</p>
          <h1>检测记录</h1>
        </div>
        <a className="button-link primary" href="#/">
          <Icon name="upload" size={17} />
          上传文档
        </a>
      </div>
      {students.length > 0 && (
        <label className="student-select" htmlFor="record-student">
          查看谁的记录
          <select
            id="record-student"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.student_no}（{s.version_count} 份记录）
              </option>
            ))}
          </select>
        </label>
      )}
      {students.length > 0 && (
        <div className="student-switcher" aria-label="选择学生">
          {students.map((s) => (
            <button
              key={s.id}
              className="student-chip"
              aria-pressed={s.id === selected}
              onClick={() => setSelected(s.id)}
            >
              <span className="avatar">{s.name.slice(-2)}</span>
              <span>
                <strong>{s.name}</strong>
                <small>{s.student_no}</small>
              </span>
              <span className="chip-count">{s.version_count}</span>
            </button>
          ))}
        </div>
      )}
      {!!versions.length && (
        <div className="record-tools">
          <div className="filter-pills" aria-label="材料类型">
            <button aria-pressed={!material} onClick={() => setMaterial("")}>
              全部
            </button>
            {types.map((t) => (
              <button
                key={t}
                aria-pressed={material === t}
                onClick={() => setMaterial(t)}
              >
                {standard.material_types[t] || t}
              </button>
            ))}
          </div>
          <label className="search-field">
            <Icon name="search" size={18} />
            <input
              type="search"
              aria-label="搜索题目或文件名"
              placeholder="搜索题目或文件名"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      )}
      {error ? (
        <div className="error" role="alert">
          {error}
          <button
            className="text-button"
            onClick={() => setAttempt(attempt + 1)}
          >
            重试
          </button>
        </div>
      ) : loading ? (
        <div
          className="record-skeleton"
          role="status"
          aria-label="正在读取记录"
        >
          <div />
          <div />
        </div>
      ) : visible.length ? (
        <div className="record-grid" ref={grid} key={selected}>
          {visible.map((items) => {
            const v = items[0],
              summary = v.summary;
            return (
              <article className="record-card" key={v.paper_id}>
                <div className="record-card-top">
                  <div className="file-badge">
                    <Icon name="file" size={25} />
                    <small>{v.filename.split(".").pop()?.toUpperCase()}</small>
                  </div>
                  <div className="record-card-title">
                    <div className="record-tags">
                      <span>{standard.material_types[v.material_type]}</span>
                      <span>V{v.number}</span>
                      <span
                        className={v.status === "completed" ? "completed" : ""}
                      >
                        {v.status === "completed" ? (
                          <>
                            <Icon name="check" size={13} />
                            已完成
                          </>
                        ) : v.status === "failed" ? (
                          "未完成"
                        ) : (
                          "处理中"
                        )}
                      </span>
                    </div>
                    <h2>
                      <a href={link(v)}>{v.title}</a>
                    </h2>
                    <p className="filename">{v.filename}</p>
                  </div>
                </div>
                {summary && (
                  <div className="record-counts">
                    <span>
                      <b>{summary.fixed}</b>处已修改
                    </span>
                    <span>
                      <b>{summary.issues + summary.pending}</b>项待确认
                    </span>
                    <span>
                      <b>{summary.passed}</b>项通过
                    </span>
                  </div>
                )}
                <div className="record-card-bottom">
                  <span className="record-date">
                    <Icon name="clock" size={14} />
                    {stamp(v.created_at)}
                    {summary && summary.rule_version !== standard.version && (
                      <small>旧规范</small>
                    )}
                  </span>
                  <a className="record-open" href={link(v)}>
                    查看结果
                    <Icon name="arrow" size={17} />
                  </a>
                </div>
                {items.length > 1 && (
                  <details className="version-history">
                    <summary>
                      历史版本 <span>{items.length - 1}</span>
                      <Icon name="chevron" size={15} />
                    </summary>
                    <div>
                      {items.slice(1).map((old) => (
                        <a href={link(old)} key={old.id}>
                          <strong>V{old.number}</strong>
                          <span>{stamp(old.created_at)}</span>
                          <small>
                            {old.summary
                              ? `${old.summary.fixed} 处修改 · ${old.summary.issues + old.summary.pending} 项待确认`
                              : old.status === "failed"
                                ? "未完成"
                                : "处理中"}
                          </small>
                          <Icon name="arrow" size={14} />
                        </a>
                      ))}
                    </div>
                  </details>
                )}
                {summary?.has_correction && (
                  <a
                    className="record-download"
                    href={`${ROOT}/students/${selected}/versions/${v.id}/corrected`}
                  >
                    <Icon name="download" size={14} />
                    下载修改版
                  </a>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-state">
          <Icon name={query || material ? "search" : "file"} size={38} />
          <h2>{query || material ? "没有找到对应文档" : "还没有检测记录"}</h2>
          <p>
            {query || material
              ? "换个关键词，或查看全部材料。"
              : "上传一份文档，处理结果会保存在这里。"}
          </p>
          {query || material ? (
            <button
              className="text-button"
              onClick={() => {
                setQuery("");
                setMaterial("");
              }}
            >
              查看全部
            </button>
          ) : (
            <a className="button-link primary" href="#/">
              上传文档
            </a>
          )}
        </div>
      )}
    </div>
  );
}
