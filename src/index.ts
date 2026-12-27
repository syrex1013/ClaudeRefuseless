import { loadConfig } from "./config.ts";
import { createApp } from "./proxy/server.ts";
const config = loadConfig();
const { app, store } = createApp(config);
const server = Bun.serve({
  hostname: config.HOST,
  port: config.PORT,
  fetch: app.fetch,
  idleTimeout: 0,
});
store.log("startup", {
  url: server.url.toString(),
  dashboard: config.DASHBOARD_ENABLED,
  classifier: config.CLASSIFIER_PROVIDER,
});
let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  store.log("shutdown", { signal });
  for (const listener of store.listeners)
    listener({
      timestamp: new Date().toISOString(),
      id: "shutdown",
      model: "",
      risk: null,
      rewrite: false,
      refusal: false,
      retry: 0,
      fallback: false,
      latency: 0,
      status: 0,
      completed: false,
    });
  const force = setTimeout(() => {
    void server.stop(true);
    process.exit(0);
  }, 5000);
  await server.stop();
  clearTimeout(force);
  process.exit(0);
}
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
