import { fetch as undiciFetch, Agent } from "undici";

/** Shared HTTP agent with keep-alive to avoid socket exhaustion. */
const sharedAgent = new Agent({ keepAliveTimeout: 60000 });

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal; dispatcher?: unknown; body?: string }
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

/**
 * Perform a request and return parsed JSON.
 * Non-2xx responses throw HttpError.
 * Returns null for 204 No Content responses.
 */
export async function requestJson(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  fetchImpl: FetchLike = undiciFetch as FetchLike
): Promise<unknown> {
  // Add Content-Type header when sending a body
  const requestHeaders = body !== undefined
    ? { ...headers, "Content-Type": "application/json" }
    : headers;

  const response = await fetchImpl(url, {
    method,
    headers: requestHeaders,
    signal: AbortSignal.timeout(30_000),
    dispatcher: sharedAgent,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const responseText = await response.text();
    throw new HttpError(response.status, responseText);
  }
  // 204 No Content returns null instead of parsing JSON
  if (response.status === 204) {
    return null;
  }
  return response.json();
}
