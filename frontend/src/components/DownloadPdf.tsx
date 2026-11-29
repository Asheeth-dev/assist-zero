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
        // 503 = the server has no PDF renderer; its install hint is for operators, not candidates.
        throw new ApiError(res.status === 503 ? 'PDFs cannot be generated on this server right now. Your submitted answers are safe; ask the invigilator to enable the PDF renderer, then try again.'
          : typeof body.detail === 'string' ? body.detail : `Download failed (${res.status}).`, res.status)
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
        <FileDown aria-hidden className="size-4" />{busy ? 'Rendering signed PDF…' : label}
      </button>
      {error && <ErrorBanner message={error} onRetry={() => void go()} />}
    </div>
  )
}
