import type { Fix } from "../types";

export function changeValue(text: string, label: string) {
  if (!label.endsWith("字号")) return text;
  const names: Record<string, string> = {
    "9": "小五",
    "10.5": "五号",
    "12": "小四",
    "14": "四号",
    "15": "小三",
    "16": "三号",
    "18": "小二",
    "22": "二号",
    "24": "小一",
    "26": "一号",
  };
  return text
    .split("、")
    .map((part) => {
      const n = Number(part);
      return Number.isFinite(n) && part.trim()
        ? `${names[String(n)] ? names[String(n)] + " · " : ""}${n} 磅`
        : part;
    })
    .join(" / ");
}

export function ChangeTable({ fixes }: { fixes: Fix[] }) {
  const groups = new Map<string, Fix[]>();
  fixes.forEach((f) => {
    const key = JSON.stringify([f.label, f.before, f.after]);
    groups.set(key, [...(groups.get(key) || []), f]);
  });
  return (
    <div className="change-table-wrap">
      <table className="change-table">
        <caption className="visually-hidden">
          本次自动修改的内容、位置及前后对照
        </caption>
        <thead>
          <tr>
            <th scope="col">修改内容及位置</th>
            <th scope="col">原来</th>
            <th scope="col">修改后</th>
          </tr>
        </thead>
        <tbody>
          {Array.from(groups, ([key, items]) => {
            const first = items[0];
            const places = new Map<string, number>();
            items.forEach((f) => {
              const place = f.location.split(" · 段落")[0];
              places.set(place, (places.get(place) || 0) + 1);
            });
            return (
              <tr key={key}>
                <th scope="row">
                  <strong>{first.label}</strong>
                  <span className="change-count">{items.length} 处</span>
                  <p>
                    {items.length === 1
                      ? first.location
                      : Array.from(places, ([p, n]) => `${p}（${n}处）`).join(
                          "；",
                        )}
                  </p>
                </th>
                <td>
                  <span className="cell-label" aria-hidden="true">
                    原来
                  </span>
                  {changeValue(first.before, first.label)}
                </td>
                <td>
                  <span className="cell-label" aria-hidden="true">
                    修改后
                  </span>
                  {changeValue(first.after, first.label)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
