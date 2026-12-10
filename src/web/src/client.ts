import type { Version } from "./types";

export const ROOT = "/api/workbench";
export async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(ROOT + path, options);
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      typeof error?.detail === "string"
        ? error.detail
        : `请求未完成（${response.status}）`,
    );
  }
  return response.json();
}
export const versionPath = (version: Pick<Version, "student_id" | "id">) =>
  `/students/${version.student_id}/versions/${version.id}`;
export const stamp = (value: string) =>
  new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
export function go(path: string) {
  window.location.hash = path;
}
export const message = (error: unknown) =>
  error instanceof Error ? error.message : "请求未完成，请重试";
