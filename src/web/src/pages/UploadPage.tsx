import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button-clean";
import { Icon } from "../components/Icon";
import { go, message, request } from "../client";
import type { Inspection, Standard, Version } from "../types";
import { Processing } from "../components/Processing";

const multipleFiles = "请一次上传一份文档";

function UploadFolder() {
  return (
    <svg
      className="upload-folder"
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
    >
      <path
        fill="#80a7e5"
        d="M10 22a6 6 0 0 1 6-6h17l7 6h32a6 6 0 0 1 6 6v29a7 7 0 0 1-7 7H17a7 7 0 0 1-7-7Z"
      />
      <rect
        className="folder-sheet"
        x="20" y="14" width="46" height="44" rx="4"
        fill="#e5efff" stroke="#aac4eb"
      />
      <g className="folder-paper">
        <path
          d="M26 55V13a4 4 0 0 1 4-4h27l10 10v36Z"
          fill="white" stroke="#adc6ed"
        />
        <path d="M57 9v7a3 3 0 0 0 3 3h7" fill="#e7effe" stroke="#adc6ed" />
        <path
          d="M33 20h15m-15 6h25m-25 6h19"
          stroke="#afc8ef" strokeWidth="2" strokeLinecap="round"
        />
      </g>
      <g className="folder-cover">
        <path
          d="M7 36a5 5 0 0 1 5-6h23l6 5h35a5 5 0 0 1 5 6l-3 17a8 8 0 0 1-8 7H18a8 8 0 0 1-8-7Z"
          fill="currentColor"
        />
        <path
          d="M44 57V42m-6 6 6-6 6 6"
          stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export function UploadPage({
  standard,
  recheck,
  onCancel,
}: {
  standard: Standard;
  recheck?: Inspection;
  onCancel?: () => void;
}) {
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
  const [draggedFiles, setDraggedFiles] = useState(0);
  const drag = draggedFiles > 1 ? "multiple" : draggedFiles ? "ready" : undefined;
  const [error, setError] = useState("");
  const [inspection, setInspection] = useState<Inspection | undefined>(recheck);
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
  const alert = error && !drag && (
    <p role="alert" className="error">
      {error}
    </p>
  );
  return (
    <div className="upload-page page-enter">
      <h1>{inspection ? "确认文档信息" : "上传文档"}</h1>
      <p className="intro">
        {inspection ? inspection.filename : "自动识别材料，按至诚规范检查并修改"}
      </p>
      {inspection && alert}
      {inspection ? (
        <form className="identity-form" onSubmit={confirm}>
          {inspection.identity.warnings.length > 0 && (
            <p className="form-note">
              {inspection.identity.warnings.map((warning) => warning.replace(/。$/, "")).join("；")}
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
                if (onCancel) return onCancel();
                setInspection(undefined);
                setError("");
              }}
            >
              {recheck ? "返回原记录" : "换一份文档"}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <button
            type="button"
            className="dropzone"
            data-drag={drag}
            aria-labelledby="upload-action"
            aria-describedby="upload-hint upload-limit"
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              const { types, items } = e.dataTransfer;
              // File names stay protected until drop. Some browsers expose only the type.
              const count = types.includes("Files")
                ? Array.from(items).filter((item) => item.kind === "file").length || 1
                : 0;
              e.dataTransfer.dropEffect = count === 1 ? "copy" : "none";
              setDraggedFiles(count);
            }}
            onDragLeave={() => setDraggedFiles(0)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggedFiles(0);
              if (e.dataTransfer.files.length > 1) setError(multipleFiles);
              else void upload(e.dataTransfer.files[0]);
            }}
          >
            <svg className="drop-outline" aria-hidden="true">
              <rect width="100%" height="100%" rx="19" />
            </svg>
            <UploadFolder />
            <span id="upload-hint">
              {drag === "multiple"
                ? multipleFiles
                : drag === "ready"
                  ? "松开即可上传"
                  : "将文档拖到这里"}
            </span>
            <span className="button-link primary" id="upload-action">
              选择文档
            </span>
            <small id="upload-limit">DOC / DOCX · 最大 40 MB</small>
          </button>
          <input
            ref={input}
            type="file"
            accept=".doc,.docx"
            aria-label="选择 Word 文档"
            hidden
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          {alert}
        </>
      )}
      {!inspection && (
        <details className="upload-options">
          <summary>
            规范选择 ·{" "}
            {selectedMaterial
              ? standard.material_types[selectedMaterial]
              : "自动识别"}
            <Icon name="chevron" size={16} />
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
