import { useEffect, useState } from "react";
import { Icon } from "./Icon";

export function Processing({
  filename,
  status = "reading",
}: {
  filename: string;
  status?: string;
}) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    setElapsed(0);
    const started = Date.now();
    const timer = setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [status]);
  const phases: Record<string, number> = {
    reading: 0,
    queued: 0,
    running: 1,
    fixing: 2,
    rechecking: 3,
  };
  const phase = phases[status] ?? 0;
  const labels = ["读取文档", "检查规范", "修复格式", "复查结果"];
  const descriptions = [
    /\.doc$/i.test(filename)
      ? "正在转换 DOC，读取正文与格式"
      : "正在读取正文与格式",
    "正在核对材料对应的至诚规范",
    "正在生成修复副本",
    "正在检查修复结果并整理报告",
  ];
  return (
    <div className="processing-page page-enter">
      <div className="processing-art" aria-hidden="true">
        <div className="processing-orbit" />
        <div className="processing-document">
          <Icon name="file" size={44} />
          <span className="scan-line" />
        </div>
      </div>
      <div className="processing-caption" key={phase}>
        <h1>{labels[phase]}</h1>
        <p
          className="processing-description"
          role="status"
          aria-live="polite"
          key={status}
        >
          {descriptions[phase]}…
        </p>
      </div>
      <div className="processing-file">
        <Icon name="file" size={17} />
        <span>{filename}</span>
      </div>
      <ol className="process-steps" aria-label="处理进度">
        {labels.map((label, i) => (
          <li
            key={label}
            className={i < phase ? "done" : i === phase ? "current" : ""}
            aria-current={i === phase ? "step" : undefined}
          >
            <span className="step-node">
              <span className="step-number" aria-hidden={i < phase}>
                {i + 1}
              </span>
              <span className="step-check" aria-hidden="true">
                <Icon name="check" size={17} />
              </span>
            </span>
            <span>{label}</span>
            <small>
              {i < phase ? "已完成" : i === phase ? "进行中" : "等待"}
            </small>
          </li>
        ))}
      </ol>
      <div className="processing-footer">
        <span>
          <Icon name="clock" size={15} />
          本阶段 {elapsed} 秒
        </span>
        <a href="#/records">查看检测记录</a>
      </div>
    </div>
  );
}
