import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button-clean";
import { go, message, request } from "../client";
import type { Inspection, Standard, Version } from "../types";
import { Processing } from "../components/Processing";

export function UploadPage({ standard }: { standard: Standard }) {
  const input = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [inspection, setInspection] = useState<Inspection>();
  const [filename, setFilename] = useState("");
  const [selectedMaterial, setSelectedMaterial] = useState("");
  async function upload(file?: File) {
    if (!file || busyRef.current) return;
    setError("");
    if (!/\.docx?$/i.test(file.name)) {
      setError("请选择 DOC 或 DOCX 文档");
      return;
    }
    if (file.size > 40 * 1024 * 1024) {
      setError("文件超过 40 MB，请压缩图片后上传");
      return;
    }
    setInspection(undefined);
    setFilename(file.name);
    setBusy(true);
    busyRef.current = true;
    try {
      const body = new FormData();
      body.append("file", file);
      if (selectedMaterial) body.append("material_type", selectedMaterial);
      const item = await request<Inspection>("/process", {
        method: "POST",
        body,
      });
      if (!active.current) return;
      if (item.version)
        go(`/work/${item.version.student_id}/${item.version.id}`);
      else setInspection(item);
    } catch (e) {
      if (active.current) setError(message(e));
    } finally {
      setBusy(false);
      busyRef.current = false;
      if (input.current) input.current.value = "";
    }
  }
  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inspection || busyRef.current) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    busyRef.current = true;
    setError("");
    try {
      const item = await request<Version>("/versions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
          upload_id: inspection.upload_id,
          confirmed: true,
        }),
      });
      if (!active.current) return;
      go(`/work/${item.student_id}/${item.id}`);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      busyRef.current = false;
    }
  }
  if (busy && !inspection) return <Processing filename={filename} />;
  return (
    <div className="upload-page page-enter">
      <h1>
        {inspection ? "确认文档信息" : busy ? "正在读取文档" : "上传文档"}
      </h1>
      <p className="intro">
        {inspection
          ? inspection.filename
          : busy
            ? filename
            : "自动识别材料，按至诚规范检查并修改"}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {inspection ? (
        <form className="identity-form" onSubmit={confirm}>
          {inspection.identity.warnings.length > 0 && (
            <p className="form-note">
              {inspection.identity.warnings.join("；")}
            </p>
          )}
          <div className="form-pair">
            <label>
              姓名
              <input
                name="name"
                defaultValue={inspection.identity.values.name}
                required
                maxLength={30}
              />
            </label>
            <label>
              学号
              <input
                name="student_no"
                defaultValue={inspection.identity.values.student_no}
                required
                maxLength={32}
              />
            </label>
          </div>
          <label>
            题目
            <input
              name="title"
              defaultValue={inspection.identity.values.title}
              required
              maxLength={200}
            />
          </label>
          <label>
            材料类型
            <select
              name="material_type"
              defaultValue={
                selectedMaterial ||
                (inspection.identity.suggested_material &&
                standard.material_types[inspection.identity.suggested_material]
                  ? inspection.identity.suggested_material
                  : inspection.material_type &&
                      standard.material_types[inspection.material_type]
                    ? inspection.material_type
                    : "")
              }
              required
            >
              <option value="" disabled>
                请选择
              </option>
              {Object.entries(standard.material_types).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <input
            type="hidden"
            name="paper_type"
            value={inspection.paper_type || "unclassified"}
          />
          <div className="actions">
            <Button type="submit" size="lg" loading={busy}>
              确认并继续
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={busy}
              onClick={() => {
                setInspection(undefined);
                setError("");
              }}
            >
              换一份文档
            </Button>
          </div>
        </form>
      ) : busy ? (
        <div className="processing" role="status">
          <span className="spinner" aria-hidden="true" />
          正在解析文档信息…
        </div>
      ) : (
        <div
          className={`dropzone ${dragging ? "dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length > 1) setError("请一次上传一份文档");
            else void upload(e.dataTransfer.files[0]);
          }}
        >
          <svg
            width="36"
            height="42"
            viewBox="0 0 36 42"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path
              d="M9 3h13l8 8v27H6V3h3M22 3v9h8M18 31V19m-6 6 6-6 6 6"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
          <p>将文档拖到这里</p>
          <Button size="lg" onClick={() => input.current?.click()}>
            选择文档
          </Button>
          <input
            ref={input}
            type="file"
            accept=".doc,.docx"
            aria-label="选择 Word 文档"
            hidden
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          <small>DOC / DOCX · 最大 40 MB</small>
        </div>
      )}
      {!inspection && (
        <details className="upload-options">
          <summary>
            规范选择 ·{" "}
            {selectedMaterial
              ? standard.material_types[selectedMaterial]
              : "自动识别"}
          </summary>
          <label>
            应用规范
            <select
              value={selectedMaterial}
              onChange={(e) => setSelectedMaterial(e.target.value)}
            >
              <option value="">自动识别材料</option>
              {Object.entries(standard.material_types).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </details>
      )}
      <a
        className="standard-link"
        href={standard.source_url}
        target="_blank"
        rel="noreferrer"
      >
        至诚学院 · 2027 届规范
      </a>
    </div>
  );
}
