import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { SESSION_LOST } from '../lib/api'

export const inputCls =
  'w-full rounded-md border border-line bg-bg px-3 py-2 text-fg placeholder:text-muted disabled:opacity-70'
export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent transition-[box-shadow,transform] hover:shadow-lg hover:shadow-black/40 enabled:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60'
export const btnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-md border border-line bg-raised px-3 py-2 font-medium text-fg transition-[border-color,transform] hover:border-fg enabled:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60'

export function Section({ title, id, children, description }: { title: string; id: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-line bg-surface p-5">
      <h2 id={id} className="text-lg font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  )
}

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block font-medium">{label}</label>
      {children}
      {hint && <p id={`${htmlFor}-hint`} className="mt-1 text-sm text-muted">{hint}</p>}
    </div>
  )
}

type Tone = 'ok' | 'warn' | 'bad' | 'neutral'
const toneCls: Record<Tone, string> = {
  ok: 'border-ok text-ok', warn: 'border-warn text-warn', bad: 'border-bad text-bad', neutral: 'border-line text-muted',
}

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs font-bold tracking-wide ${toneCls[tone]}`}>{children}</span>
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md border border-bad bg-raised p-3 text-fg">
      <XCircle aria-hidden className="mt-0.5 size-5 shrink-0 text-bad" />
      <p className="flex-1">{message}</p>
      {onRetry && <button type="button" className={btnSecondary} onClick={onRetry}>Try again</button>}
    </div>
  )
}

/** A page could not load its exam session. A lost session offers a new exam, because retrying cannot bring it back. */
export function SessionLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  if (message !== SESSION_LOST) return <ErrorBanner message={message} onRetry={onRetry} />
  return (
    <div className="space-y-4">
      <ErrorBanner message={message} />
      <Link to="/" className={btnPrimary}>Start a new exam</Link>
    </div>
  )
}

export function Notice({ tone, children }: { tone: 'ok' | 'warn'; children: ReactNode }) {
  const Icon = tone === 'ok' ? CheckCircle2 : AlertTriangle
  return (
    <div className={`flex items-start gap-3 rounded-md border bg-raised p-3 ${tone === 'ok' ? 'border-ok' : 'border-warn'}`}>
      <Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${tone === 'ok' ? 'text-ok' : 'text-warn'}`} />
      <div className="flex-1 text-sm">{children}</div>
    </div>
  )
}

export function Loading({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-muted">
      <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> {label}
    </p>
  )
}

const STEPS = ['Setup', 'Dictionary approval', 'Exam', 'Submitted']

/** Where the candidate is in the four-step journey, so nobody wonders what comes next. */
export function Steps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <ol aria-label="Exam progress" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {STEPS.map((name, i) => {
        const n = i + 1
        return (
          <li key={name} aria-current={n === current ? 'step' : undefined} className={n === current ? 'font-semibold text-fg' : 'text-muted'}>
            <span className={`mr-1.5 inline-flex size-5 items-center justify-center rounded-full border font-mono text-xs ${n === current ? 'border-accent text-accent' : 'border-line'}`}>
              {n < current ? <CheckCircle2 aria-hidden className="size-3.5 text-ok" /> : n}
            </span>
            {name}{n < current && <span className="sr-only"> (done)</span>}
          </li>
        )
      })}
    </ol>
  )
}

export function Hash({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="break-all font-mono text-sm">{value}</dd>
    </div>
  )
}
