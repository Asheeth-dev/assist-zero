import { FileDown } from 'lucide-react'
import { useState } from 'react'
import { ApiError } from '../lib/api'
import { btnSecondary, ErrorBanner } from './ui'

/** Fetches a generated PDF (first request renders it, ~1–3 s) and hands it to the browser as a download. */
export function DownloadPdf({ path, label, filename }: { path: string; label: string; filename: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function go() {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api${path}`, { credentials: 'same-origin' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new ApiError(typeof body.detail === 'string' ? body.detail : `Download failed (${res.status}).`, res.status)
      }
      const url = URL.createObjectURL(await res.blob())
      const a = Object.assign(document.createElement('a'), { href: url, download: filename })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Cannot reach the server. Please retry.')
    } finally { setBusy(false) }
  }
  return (
    <div className="space-y-2">
      <button type="button" className={btnSecondary} onClick={() => void go()} disabled={busy} aria-busy={busy}>
        <FileDown aria-hidden className="size-4" />{busy ? 'Generating PDF…' : label}
      </button>
      {error && <ErrorBanner message={error} onRetry={() => void go()} />}
    </div>
  )
}
