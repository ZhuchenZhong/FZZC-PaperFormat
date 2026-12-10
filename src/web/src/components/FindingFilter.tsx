import { useId } from "react";
import type { Finding } from "../types";

export function findingCategory(finding: Finding) {
  if (finding.category) return finding.category;
  if (finding.key.startsWith("manual.") && !["manual.layout", "manual.objects", "manual.typography"].includes(finding.key)) return "manual";
  return finding.status === "pending" ? "unavailable" : "automatic";
}

export function findingLabel(finding: Finding) {
  if (finding.status === "pass") return "已通过";
  if (findingCategory(finding) === "manual") return "人工判断";
  if (findingCategory(finding) === "unavailable") return "检查未完成";
  return finding.severity === "suggestion" ? "建议调整" : "需修改";
}

export function matchesFilter(finding: Finding, filter: string) {
  return filter === "all" || (filter === "issue" ? finding.status === "issue" : findingCategory(finding) === filter);
}

export function FindingFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <search aria-label="筛选检查结果">
      <label className="inspector-filter" htmlFor={id}>
        筛选项目
        <select id={id} name="finding-category" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="all">全部项目</option>
          <option value="issue">需修改</option>
          <option value="manual">人工判断</option>
          <option value="unavailable">检查未完成</option>
        </select>
      </label>
    </search>
  );
}
