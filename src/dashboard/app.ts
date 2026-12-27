// Browser-only module, transpiled by Bun on first dashboard request.
interface EventRow {
  timestamp: string;
  id: string;
  model: string;
  risk: number | null;
  rewrite: boolean;
  refusal: boolean;
  retry: number;
  fallback: boolean;
  latency: number;
  status: number;
  completed: boolean;
  prompt?: string;
}
interface Snapshot {
  requests: number;
  rewrites: number;
  rewrittenRequests: number;
  refusalCount: number;
  recoveredRefusals: number;
  fallbackAttempts: number;
  classifierErrors: number;
  averageRisk: number;
  cacheHits: number;
  cacheMisses: number;
  recent?: EventRow[];
}
let events: EventRow[] = [];
const element = (id: string) => document.getElementById(id)!;
const percent = (a: number, b: number) =>
  `${(b ? (a / b) * 100 : 0).toFixed(1)}%`;
function render(stats: Snapshot) {
  const values: [string, string | number][] = [
    ["Requests", stats.requests],
    ["Rewrite Rate", percent(stats.rewrittenRequests, stats.requests)],
    ["Refusals", stats.refusalCount],
    ["Recovered Refusals", stats.recoveredRefusals],
    ["Fallbacks", stats.fallbackAttempts],
    ["Classifier Errors", stats.classifierErrors],
    ["Average Refusal Risk", percent(stats.averageRisk, 1)],
    [
      "Cache Hit Rate",
      percent(stats.cacheHits, stats.cacheHits + stats.cacheMisses),
    ],
  ];
  const cards = element("cards");
  cards.replaceChildren();
  for (const [label, value] of values) {
    const card = document.createElement("article");
    card.className = "card";
    const p = document.createElement("p"),
      strong = document.createElement("strong");
    p.textContent = label;
    strong.textContent = String(value);
    card.append(p, strong);
    cards.append(card);
  }
  const rows = element("events");
  rows.replaceChildren();
  for (const e of [...events].reverse()) {
    const row = document.createElement("tr");
    for (const value of [
      new Date(e.timestamp).toLocaleTimeString(),
      e.id.slice(0, 8),
      e.model,
      e.risk === null ? "—" : percent(e.risk, 1),
      e.rewrite ? "yes" : "no",
      e.refusal ? "yes" : "no",
      e.retry,
      e.fallback ? "yes" : "no",
      `${e.latency} ms`,
      e.status,
    ]) {
      const td = document.createElement("td");
      td.textContent = String(value);
      if (value === "yes") td.className = "yes";
      row.append(td);
    }
    if (e.prompt) row.title = e.prompt;
    rows.append(row);
  }
  draw(
    "risk",
    events.map((_, i) => {
      const risks = events
        .slice(Math.max(0, i - 9), i + 1)
        .flatMap((e) => (e.risk === null ? [] : [e.risk]));
      return risks.reduce((a, b) => a + b, 0) / Math.max(1, risks.length);
    }),
    "#8eb5e8",
  );
  draw(
    "outcomes",
    events.map((e) => (e.completed ? 1 : 0)),
    "#8eb5e8",
    events.map((e) => (e.refusal ? 1 : 0)),
  );
}
function draw(id: string, values: number[], color: string, second?: number[]) {
  const canvas = element(id) as HTMLCanvasElement,
    width = canvas.clientWidth,
    height = canvas.clientHeight,
    ratio = devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const c = canvas.getContext("2d")!;
  c.scale(ratio, ratio);
  c.strokeStyle = "#2b333e";
  for (let y = 0; y < 4; y++) {
    c.beginPath();
    c.moveTo(0, 10 + (y * (height - 20)) / 3);
    c.lineTo(width, 10 + (y * (height - 20)) / 3);
    c.stroke();
  }
  function line(data: number[], stroke: string) {
    c.strokeStyle = stroke;
    c.lineWidth = 2;
    c.beginPath();
    data.forEach((v, i) => {
      const x = (i / Math.max(1, data.length - 1)) * width,
        y = height - 10 - v * (height - 20);
      if (!i) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.stroke();
  }
  line(values, color);
  if (second) line(second, "#e5aa70");
}
let latest: Snapshot | undefined;
const source = new EventSource("/events");
source.addEventListener("snapshot", (message: MessageEvent<string>) => {
  latest = JSON.parse(message.data) as Snapshot;
  events = latest.recent ?? [];
  render(latest);
});
source.addEventListener("update", (message: MessageEvent<string>) => {
  const value = JSON.parse(message.data) as {
    event: EventRow;
    stats: Snapshot;
  };
  if (value.event.id === "shutdown") return;
  events = [...events, value.event].slice(-200);
  latest = value.stats;
  render(latest);
});
source.onopen = () => {
  element("connection").textContent = "Live connection";
};
source.onerror = () => {
  element("connection").textContent = "Reconnecting";
};
window.addEventListener("resize", () => {
  if (latest) render(latest);
});
export {};
