import { fetch as undiciFetch, Agent } from "undici";

/** Shared HTTP agent with keep-alive to avoid socket exhaustion. */
const sharedAgent = new Agent({ keepAliveTimeout: 60000 });

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal; dispatcher?: unknown }
) => Promise<{ ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> }>;

/** Minimal mock fetch for testing; matches FetchLike shape. */
export type MockFetch = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export class HttpError extends Error {
  constructor(public readonly status: number, public readonly body: string) {
    super(`HTTP ${String(status)}: ${body.slice(0, 500)}`);
    this.name = "HttpError";
  }
}

/**
 * Perform a GET request and return parsed JSON.
 * Non-2xx responses throw HttpError.
 */
export async function getJson(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike = undiciFetch as FetchLike
): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(30_000),
    dispatcher: sharedAgent,
  });
  if (!response.ok) {
    const body = await response.text();
    throw new HttpError(response.status, body);
  }
  return response.json();
}
