/**
 * Spaces calls out to at most `perSecond`, regardless of how many callers are
 * racing. TMDB's documented ceiling is "somewhere in the 40 requests per
 * second range" and is explicitly subject to change, so callers should sit
 * well under it.
 */
export function createThrottle(perSecond: number) {
  const minIntervalMs = 1000 / perSecond;
  let nextSlot = 0;

  return async function schedule<T>(fn: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const runAt = Math.max(now, nextSlot);
    nextSlot = runAt + minIntervalMs;

    const delay = runAt - now;
    if (delay > 0) {
      await sleep(delay);
    }
    return fn();
  };
}

export function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    readonly body: string,
  ) {
    super(`HTTP ${status} for ${url}: ${body.slice(0, 200)}`);
    this.name = "HttpError";
  }
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  /** Status codes worth retrying. 429 and 5xx by default. */
  retryOn?: (status: number) => boolean;
}

/**
 * Retries transient failures with exponential backoff, honouring `Retry-After`
 * when the server sends one.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: RetryOptions = {},
): Promise<Response> {
  const {
    attempts = 4,
    baseDelayMs = 500,
    retryOn = (status) => status === 429 || status >= 500,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.ok) return res;

      if (!retryOn(res.status) || attempt === attempts - 1) {
        return res;
      }

      const retryAfter = Number(res.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : baseDelayMs * 2 ** attempt;
      await sleep(waitMs);
    } catch (err) {
      lastError = err;
      if (attempt === attempts - 1) break;
      await sleep(baseDelayMs * 2 ** attempt);
    }
  }

  throw lastError ?? new Error(`Request failed after ${attempts} attempts: ${url}`);
}
