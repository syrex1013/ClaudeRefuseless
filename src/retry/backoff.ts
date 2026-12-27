export type Fetch = typeof fetch;
export async function fetchWithBackoff(
  url: string,
  init: RequestInit,
  retries: number,
  timeout: number,
  fetcher: Fetch = fetch,
): Promise<Response> {
  const signal = init.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(timeout)])
    : AbortSignal.timeout(timeout);
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const response = await fetcher(url, { ...init, signal });
    if (![429, 502, 503].includes(response.status) || attempt >= retries)
      return response;
    await response.body?.cancel();
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(
        () => {
          signal.removeEventListener("abort", abort);
          resolve();
        },
        250 * 2 ** attempt,
      );
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
  }
}
