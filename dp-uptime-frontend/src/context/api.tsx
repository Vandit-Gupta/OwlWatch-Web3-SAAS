/**
 * Centralized API fetch helper with auth token support.
 * Handles JSON parsing, error responses, and content-type headers.
 */

const API_BASE = (import.meta.env.VITE_API_BASE ?? "http://localhost:5000").replace(/\/$/, "");

export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}/api/v1${cleanPath}`;
}

export async function apiFetch<T = any>(
  input: string,
  opts: RequestInit = {},
  token?: string | null
): Promise<{ status: number; data?: T; error?: any }> {
  const headers: Record<string, string> = { Accept: "application/json" };

  if (opts.headers instanceof Headers) {
    opts.headers.forEach((value, key) => { headers[key] = value; });
  } else if (opts.headers && typeof opts.headers === "object") {
    Object.assign(headers, opts.headers as Record<string, string>);
  }

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const hasBody = opts.body !== undefined && opts.body !== null && !(opts.body instanceof FormData);
  if (hasBody && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const finalOpts: RequestInit = {
    ...opts,
    headers,
    credentials: "include",
  };

  try {
    const res = await fetch(input, finalOpts);
    const status = res.status;

    let data: any = undefined;
    try {
      const text = await res.text();
      if (text) data = JSON.parse(text);
    } catch {
      data = undefined;
    }

    if (!res.ok) {
      return { status, error: data ?? { message: res.statusText } };
    }

    return { status, data };
  } catch (err) {
    return { status: 0, error: err };
  }
}
