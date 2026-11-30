"use client";

/** Kleine fetch-helper voor client components: gooit een Error met de servermelding. */
export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* geen JSON */
  }
  if (!res.ok) {
    const d = data as { error?: string; issues?: { path: string; message: string }[] } | null;
    const detail = d?.issues?.map((i) => `${i.path ? i.path + ": " : ""}${i.message}`).join(" · ");
    throw new Error(detail || d?.error || `Verzoek mislukt (${res.status})`);
  }
  return data as T;
}
