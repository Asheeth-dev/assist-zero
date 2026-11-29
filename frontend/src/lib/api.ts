export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

type Detail = string | { msg: string; loc?: (string | number)[] }[] | undefined

function readable(detail: Detail, status: number): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail.map((d) => `${(d.loc ?? []).filter((p) => p !== 'body').join(' › ').replace(/_/g, ' ')}: ${d.msg.replace(/^Value error, /, '')}`).join('; ')
  }
  return status >= 500 ? 'The server had a problem. Your data is safe — please retry.' : `Request failed (${status}).`
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: init?.method ?? (init?.body ? 'POST' : 'GET'),
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
      credentials: 'same-origin',
    })
  } catch {
    throw new ApiError('Cannot reach the Assist Zero server. Check that the backend is running, then retry.', 0)
  }
  const data = await res.json().catch(() => undefined)
  if (!res.ok) {
    const msg = readable(data?.detail, res.status)
    // A student cookie belongs to one browser: say how to recover, not just what failed.
    throw new ApiError(res.status === 401 && path.startsWith('/sessions/') ? `${msg} Use the browser that started this exam, or start a new one from the home page.` : msg, res.status)
  }
  return data as T
}
