import { test, expect } from "bun:test";
import { MemoryCache, cacheKey } from "../src/cache/memory.ts";
import { Inflight } from "../src/cache/inflight.ts";
import { createApp } from "../src/proxy/server.ts";
import { config, fakeFetch, chat, score, body } from "./helpers.ts";
test("cache keys hashed, bounded, expire, do not share mutable values", async () => {
  const key = cacheKey("secret prompt");
  expect(key).toMatch(/^[a-f0-9]{64}$/);
  const c = new MemoryCache<{ n: number }>(0.01, 1);
  c.set(key, { n: 1 });
  c.get(key)!.n = 2;
  expect(c.get(key)?.n).toBe(1);
  c.set("other", { n: 3 });
  expect(c.get(key)).toBeUndefined();
  await Bun.sleep(20);
  expect(c.get("other")).toBeUndefined();
});
test("in-flight errors clear map", async () => {
  const i = new Inflight();
  await expect(
    i.run("a", () => Promise.reject(new Error("x"))),
  ).rejects.toThrow("x");
  expect(await i.run("a", async () => 4)).toBe(4);
});
test("20 concurrent identical classifier contexts call provider once", async () => {
  let calls = 0;
  const { pipeline } = createApp(
    config({ KILO_API_KEY: "k" }),
    fakeFetch(async () => {
      calls++;
      await Bun.sleep(15);
      return chat(score());
    }),
  );
  await Promise.all(Array.from({ length: 20 }, () => pipeline.run(body())));
  expect(calls).toBe(1);
  await pipeline.run(body());
  expect(calls).toBe(1);
});
