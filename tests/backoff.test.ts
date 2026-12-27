import { test, expect } from "bun:test";
import { fetchWithBackoff } from "../src/retry/backoff.ts";
import { fakeFetch } from "./helpers.ts";
test("bounded transient retry, other statuses untouched", async () => {
  let n = 0;
  const r = await fetchWithBackoff(
    "http://localhost",
    {},
    2,
    3000,
    fakeFetch(() => new Response("", { status: ++n === 3 ? 200 : 503 })),
  );
  expect(n).toBe(3);
  expect(r.status).toBe(200);
  n = 0;
  await fetchWithBackoff(
    "http://localhost",
    {},
    2,
    1000,
    fakeFetch(() => {
      n++;
      return new Response("", { status: 401 });
    }),
  );
  expect(n).toBe(1);
});
