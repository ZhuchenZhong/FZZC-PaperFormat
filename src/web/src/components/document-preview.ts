import type { HElement } from "docx-preview";

// No executable content or network access inside a manuscript preview.
export const FRAME_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
html { scrollbar-gutter: stable; overscroll-behavior: contain; background: #edf0f5; }
body { margin: 0; } #stage { position: relative; } #paper { transform-origin: top left; }
.docx-wrapper { padding: 24px !important; background: transparent !important; }
.docx-wrapper > section.docx { box-shadow: 0 2px 10px #23344914; margin-bottom: 24px; }
[data-zc-change="original"] { background-color: #fff0ed !important; box-shadow: -4px 0 #cf7868; }
[data-zc-change="corrected"] { background-color: #edf8f1 !important; box-shadow: -4px 0 #4a9b76; }
section[data-zc-change] { background-color: white !important; outline: 2px solid #b4c5bb; }
[data-zc-pending] { box-shadow: -4px 0 #c29a42; }
[data-zc-change], [data-zc-pending] { cursor: pointer; }
[data-zc-active] { outline: 2px solid #3474cd !important; outline-offset: 3px; }
mark.zc-text { color: inherit; background: #ffd5c9; text-decoration: underline #a6452e; }
body[data-side="corrected"] mark.zc-text { background: #c9ecd5; text-decoration-color: #22774b; }
::selection { background: #aec9f1; } a { pointer-events: none; color: inherit; }
</style></head><body><div id="styles"></div><div id="stage"><div id="paper"></div></div></body></html>`;

// docx-preview's pinned h hook creates nodes in the sandboxed document, so its
// CSP applies even while images/fonts are being assembled before attachment.
function frameElement(doc: Document, input: HElement | Node | string): Node {
  if (typeof input === "string") return doc.createTextNode(input);
  if ("nodeType" in input) return input as Node;
  const {
    ns,
    tagName,
    className,
    style,
    children = [],
    ...props
  } = input as HElement;
  if (tagName === "#comment") return doc.createComment(children.join(""));
  if (/^(script|iframe|object|embed|link|meta|base|form)$/i.test(tagName))
    return doc.createTextNode("");
  const node =
    tagName === "#fragment"
      ? doc.createDocumentFragment()
      : ns
        ? doc.createElementNS(ns, tagName)
        : doc.createElement(tagName);
  if (node.nodeType === 1) {
    const element = node as HTMLElement;
    if (className) element.setAttribute("class", className);
    if (typeof style === "string") element.setAttribute("style", style);
    else if (style) Object.assign(element.style, style);
    for (const [key, value] of Object.entries(props)) {
      if (/^on/i.test(key) || /^(innerHTML|outerHTML|srcdoc)$/i.test(key))
        continue;
      if (key === "href" && !String(value).startsWith("#")) continue;
      if (key === "src" && !/^(data:|blob:)/.test(String(value))) continue;
      (element as unknown as Record<string, unknown>)[key] = value;
    }
  }
  for (const child of children)
    if (child != null) node.appendChild(frameElement(doc, child));
  return node;
}

export type Position = { id: string; y: number };
export type Pane = {
  doc: Document;
  win: Window;
  anchors: Map<string, HTMLElement>;
  positions: Position[];
  width: number;
};

export async function renderPane(
  frame: HTMLIFrameElement,
  bytes: ArrayBuffer,
  side: string,
): Promise<Pane> {
  const doc = frame.contentDocument!;
  const { renderAsync } = await import("docx-preview");
  doc.body.dataset.side = side;
  await renderAsync(
    bytes,
    doc.getElementById("paper")!,
    doc.getElementById("styles")!,
    {
      h: (input) => frameElement(doc, input),
      renderAltChunks: false,
      renderComments: false,
      renderChanges: false,
      ignoreLastRenderedPageBreak: true,
      useBase64URL: true,
    },
  );
  await doc.fonts.ready;
  const anchors = new Map<string, HTMLElement>();
  doc.querySelectorAll<HTMLElement>('[id^="zc_diff_"]').forEach((marker) => {
    const id = marker.id.slice(8);
    const paragraph = marker.closest<HTMLElement>(
      id.startsWith("s") ? "section.docx" : "p",
    );
    if (paragraph && !anchors.has(id)) anchors.set(id, paragraph);
  });
  const width = Math.max(
    1,
    ...Array.from(
      doc.querySelectorAll<HTMLElement>("section.docx"),
      (s) => s.offsetWidth + 48,
    ),
  );
  return { doc, win: frame.contentWindow!, anchors, positions: [], width };
}

export function measure(pane: Pane) {
  const scrollY = pane.win.scrollY;
  pane.positions = Array.from(pane.anchors, ([id, node]) => ({
    id,
    y: node.getBoundingClientRect().top + scrollY,
  }))
    .filter((p) => p.id.startsWith("p"))
    .sort((a, b) => a.y - b.y || Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

export function scalePane(pane: Pane, zoom: string) {
  const paper = pane.doc.getElementById("paper")!;
  const scale =
    zoom === "fit"
      ? Math.min(1, (pane.doc.documentElement.clientWidth - 2) / pane.width)
      : Number(zoom);
  paper.style.width = `${pane.width}px`;
  if (CSS.supports("zoom", "1")) paper.style.zoom = String(scale);
  else {
    paper.style.transform = `scale(${scale})`;
    const stage = pane.doc.getElementById("stage")!;
    stage.style.width = `${pane.width * scale}px`;
    stage.style.height = `${paper.scrollHeight * scale}px`;
  }
  measure(pane);
}

// Use the visible paragraph and the space to the next one as the shared
// coordinate. Equal scroll percentages drift when corrected text reflows.
export function correspondingY(source: Pane, target: Pane): number {
  const at = source.win.scrollY + 28;
  const common = source.positions.filter((p) => target.anchors.has(p.id));
  let low = 0,
    high = common.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (common[mid].y <= at) low = mid + 1;
    else high = mid;
  }
  const previous = common[Math.max(0, low - 1)];
  if (!previous) return 0;
  const next = common.slice(low).find((p) => p.y > previous.y + 1);
  const targetY = (id: string) =>
    target.anchors.get(id)!.getBoundingClientRect().top + target.win.scrollY;
  const start = targetY(previous.id);
  const fraction = next
    ? Math.max(0, (at - previous.y) / (next.y - previous.y))
    : 0;
  return Math.max(
    0,
    start + (next ? fraction * (targetY(next.id) - start) : 0) - 28,
  );
}

export function markTextChange(left: HTMLElement, right: HTMLElement) {
  const a = left.textContent || "",
    b = right.textContent || "";
  if (a === b) return;
  let start = 0,
    end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (
    end < Math.min(a.length, b.length) - start &&
    a[a.length - end - 1] === b[b.length - end - 1]
  )
    end++;
  const leftChanges = new Set<number>(),
    rightChanges = new Set<number>();
  const x = a.slice(start, a.length - end),
    y = b.slice(start, b.length - end);
  // Bound the matrix for unusually long paragraphs; those use a single changed
  // range. Ordinary punctuation/spacing corrections get character-level marks.
  if (x.length * y.length <= 1_000_000) {
    const width = y.length + 1;
    const lcs = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--) {
        lcs[i * width + j] =
          x[i] === y[j]
            ? 1 + lcs[(i + 1) * width + j + 1]
            : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    let i = 0,
      j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        i++;
        j++;
      } else if (
        i < x.length &&
        (j === y.length || lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])
      )
        leftChanges.add(start + i++);
      else rightChanges.add(start + j++);
    }
  } else {
    for (let i = start; i < a.length - end; i++) leftChanges.add(i);
    for (let i = start; i < b.length - end; i++) rightChanges.add(i);
  }
  // Wrap only changed text nodes; keep their surrounding Word runs intact.
  for (const [paragraph, changes] of [
    [left, leftChanges],
    [right, rightChanges],
  ] as const) {
    const walker = paragraph.ownerDocument.createTreeWalker(
      paragraph,
      NodeFilter.SHOW_TEXT,
    );
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    let offset = 0;
    for (const node of nodes) {
      const next = offset + node.length;
      const ranges: [number, number][] = [];
      for (let i = 0; i < node.length; i++) {
        if (!changes.has(offset + i)) continue;
        const from = i;
        while (i + 1 < node.length && changes.has(offset + i + 1)) i++;
        ranges.push([from, i + 1]);
      }
      for (const [from, to] of ranges.reverse()) {
        if (to < node.length) node.splitText(to);
        const selected = from ? node.splitText(from) : node;
        const mark = paragraph.ownerDocument.createElement("mark");
        mark.className = "zc-text";
        selected.replaceWith(mark);
        mark.append(selected);
      }
      offset = next;
    }
  }
}
