import { createHash } from "node:crypto";
export function cacheKey(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export class MemoryCache<T> {
  private entries = new Map<string, { value: T; expires: number }>();
  constructor(
    private ttlSeconds = 600,
    private limit = 500,
  ) {}
  get(key: string): T | undefined {
    const hit = this.entries.get(key);
    if (!hit) return;
    if (hit.expires <= Date.now()) {
      this.entries.delete(key);
      return;
    }
    return structuredClone(hit.value);
  }
  set(key: string, value: T): void {
    if (!this.ttlSeconds) return;
    if (this.entries.size >= this.limit)
      this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, {
      value: structuredClone(value),
      expires: Date.now() + this.ttlSeconds * 1000,
    });
  }
}
