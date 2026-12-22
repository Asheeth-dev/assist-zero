import { LogOut, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Badge, btnPrimary, btnSecondary, ErrorBanner, Field, Hash, inputCls, Loading, Notice, Section } from '../components/ui'
import { DownloadPdf } from '../components/DownloadPdf'
import { announce, applySettings } from '../lib/a11y'
import { api, ApiError } from '../lib/api'
import type { AuditEvent, Integrity, IntegrityBadge, SessionDetail, SessionSummary } from '../lib/types'

const BADGE: Record<IntegrityBadge, ['ok' | 'warn' | 'bad' | 'neutral', string]> = {
  VERIFIED: ['ok', 'VERIFIED'], POLICY_TRIGGER: ['warn', 'POLICY TRIGGER'], CHAIN_INVALID: ['bad', 'CHAIN INVALID'], NOT_STARTED: ['neutral', 'NOT STARTED'],
}
const IntegrityBadgeView = ({ b }: { b: IntegrityBadge }) => <Badge tone={BADGE[b][0]}>{BADGE[b][1]}</Badge>
const mins = (s: number | null) => (s === null ? '—' : `${Math.floor(s / 60)} min`)
const time = (iso: string) => new Date(iso).toLocaleTimeString()

/** Polls `load` every `ms`; a 401 means the invigilator session expired, so the caller shows the login form. */
function usePoll<T>(load: () => Promise<T>, ms: number, onData: (d: T) => void) {
  const [error, setError] = useState<string | null>(null)
  const [authed, setAuthed] = useState<boolean | null>(null)
  const run = useCallback(async () => {
    try { onData(await load()); setAuthed(true); setError(null) }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuthed(false)
      else setError((e as Error).message)
    }
  }, [load, onData])
  useEffect(() => {
    void run()
    const t = window.setInterval(() => void run(), ms)
    return () => window.clearInterval(t)
  }, [run, ms])
  return { error, authed, setAuthed, refresh: run }
}

export function InvigilatorPage() {
  const { sid } = useParams()
  useEffect(() => applySettings({ contrast: 'dark', font_size: 'standard', zoom: 100 }), [])
  return sid ? <SessionView sid={sid} /> : <SessionList />
}

function Login({ onDone, expired }: { onDone: () => void; expired: boolean }) {
  const [passcode, setPasscode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try { await api('/invigilator/login', { body: { passcode } }); announce('Signed in.'); onDone() }
    catch (err) { setError((err as Error).message) } finally { setBusy(false); setPasscode('') }
  }
  return (
    <div className="space-y-4">
    <h1 className="text-2xl font-bold">Invigilator sign-in</h1>
    <Section id="inv-login" title="Passcode" description="Separate from the candidate console. Sessions end after 30 minutes idle or 8 hours.">
      {expired && <Notice tone="warn">Your invigilator session expired. Please sign in again.</Notice>}
      <form onSubmit={submit} className="space-y-3">
        <Field label="Invigilator passcode" htmlFor="inv-pass">
          <input id="inv-pass" type="password" className={`${inputCls} max-w-xs`} autoComplete="current-password" required maxLength={128}
            value={passcode} onChange={(e) => setPasscode(e.target.value)} autoFocus />
        </Field>
        {error && <ErrorBanner message={error} />}
        <button type="submit" className={btnPrimary} disabled={busy || !passcode}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </Section>
    </div>
  )
}

function Header({ title }: { title: string }) {
  const nav = useNavigate()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ShieldCheck aria-hidden className="size-6 text-accent" />
      <h1 className="text-2xl font-bold">{title}</h1>
      <button type="button" className={`${btnSecondary} ml-auto`} onClick={async () => { await api('/invigilator/logout', { method: 'POST' }); nav('/invigilator'); window.location.reload() }}>
        <LogOut aria-hidden className="size-4" />Sign out
      </button>
    </div>
  )
}

function SessionList() {
  const [rows, setRows] = useState<SessionSummary[] | null>(null)
  const load = useCallback(() => api<SessionSummary[]>('/invigilator/sessions'), [])
  const { error, authed, setAuthed, refresh } = usePoll(load, 5000, setRows)
  if (authed === false) return <Login expired={rows !== null} onDone={() => { setAuthed(null); void refresh() }} />
  if (!rows) return error ? <ErrorBanner message={error} onRetry={refresh} /> : <Loading label="Loading exam sessions…" />
  return (
    <div className="space-y-4">
      <Header title="Invigilator dashboard" />
      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {rows.length === 0 ? <p className="text-muted">No exam sessions yet.</p> : (
        <div className="relative overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left">
            <caption className="sr-only">Exam sessions, refreshed every 5 seconds</caption>
            <thead className="bg-surface"><tr>
              {['Candidate', 'Exam', 'Status', 'Attempted', 'Review flags', 'Time left', 'Integrity'].map((h) => <th key={h} scope="col" className="p-3">{h}</th>)}
              <th scope="col" className="p-3"><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-t border-line">
                  <th scope="row" className="p-3 font-medium">{s.candidate_name}{s.udid && <span className="block text-xs text-muted">{s.udid}{s.udid_simulated && ' (simulated)'}</span>}</th>
                  <td className="p-3 font-mono text-sm">{s.exam_id}</td>
                  <td className="p-3">{s.status.replace('_', ' ')}</td>
                  <td className="p-3">{s.attempted}/{s.question_count}</td>
                  <td className="p-3">{s.flagged}</td>
                  <td className="p-3">{mins(s.remaining_seconds)}</td>
                  <td className="p-3"><IntegrityBadgeView b={s.integrity.badge} />{s.integrity.policy_triggers > 0 && <span className="ml-2 text-sm text-muted">×{s.integrity.policy_triggers}</span>}</td>
                  <td className="p-3"><Link className="underline" to={`/invigilator/${s.id}`}>Open<span className="sr-only"> session of {s.candidate_name}</span></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function SessionView({ sid }: { sid: string }) {
  const [detail, setDetail] = useState<SessionDetail | null>(null)
  const [events, setEvents] = useState<AuditEvent[]>([])
  const [verify, setVerify] = useState<Integrity | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const lastSeq = useRef(0)

  const load = useCallback(() => api<SessionDetail>(`/invigilator/sessions/${sid}?after_seq=${lastSeq.current}`), [sid])
  const onData = useCallback((d: SessionDetail) => {
    setDetail(d)
    if (d.events.length) {
      const initialLoad = lastSeq.current === 0
      lastSeq.current = Math.max(lastSeq.current, d.events.at(-1)!.seq)
      // Overlapping polls can return the same entries; merge by sequence number so none is shown twice.
      setEvents((prev) => [...prev, ...d.events.filter((e) => e.seq > (prev.at(-1)?.seq ?? 0))])
      const triggers = d.events.filter((e) => e.event_type === 'POLICY_TRIGGER').length
      if (triggers && !initialLoad) announce(`${triggers} new policy event${triggers > 1 ? 's' : ''} logged.`)
    }
  }, [])
  const { error, authed, setAuthed, refresh } = usePoll(load, 3000, onData)

  async function runVerify() {
    setVerifying(true); setVerifyError(null)
    try {
      const v = await api<Integrity>(`/invigilator/sessions/${sid}/verify`, { method: 'POST' })
      setVerify(v)
      announce(v.valid ? `Chain verified: ${v.entries_checked} entries valid.` : `Chain invalid: ${v.errors.length} problems found.`)
    } catch (e) { setVerifyError((e as Error).message) } finally { setVerifying(false) }
  }

  // Only the candidate's own browser holds their cookie, so if it is gone after time-over, this is the only way to finalise.
  async function submitForCandidate() {
    if (!window.confirm(`Submit ${detail!.candidate_name}'s exam now? Their saved answers are locked and the audit record is signed.`)) return
    setSubmitting(true); setSubmitError(null)
    try { await api(`/invigilator/sessions/${sid}/submit`, { method: 'POST' }); announce('Exam submitted on the candidate\'s behalf.'); await refresh() }
    catch (e) { setSubmitError((e as Error).message) } finally { setSubmitting(false) }
  }

  if (authed === false) return <Login expired={detail !== null} onDone={() => { setAuthed(null); void refresh() }} />
  if (!detail) return error ? <ErrorBanner message={error} onRetry={refresh} /> : <Loading label="Loading session…" />
  const integ = verify ?? detail.integrity

  return (
    <div className="space-y-4">
      <Link to="/invigilator" className="underline">← All sessions</Link>
      <Header title={detail.candidate_name} />
      {error && <ErrorBanner message={error} onRetry={refresh} />}

      <Section id="meta" title="Session">
        <dl className="grid gap-3 sm:grid-cols-3">
          {[['Exam', detail.exam_id], ['Status', detail.status.replace('_', ' ')], ['Language', detail.language],
            ['UDID', detail.udid ? `${detail.udid}${detail.udid_simulated ? ' (simulated)' : ''}` : '—'],
            ['Time', `${detail.total_minutes} min (${detail.duration_minutes} + ${detail.total_minutes - detail.duration_minutes} compensatory)`],
            ['Time left', mins(detail.remaining_seconds)], ['Attempted', `${detail.attempted}/${detail.question_count}`],
            ['Review flags', String(detail.flagged)], ['Audit entries', String(detail.event_count)]].map(([k, v]) => (
            <div key={k}><dt className="text-xs uppercase tracking-wide text-muted">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </Section>

      <Section id="integrity" title="Integrity">
        <div className="flex flex-wrap items-center gap-3">
          <IntegrityBadgeView b={integ.badge} />
          <span className="text-sm text-muted">{integ.policy_triggers} policy event{integ.policy_triggers === 1 ? '' : 's'} (requests the scribe refused; logged neutrally, not an accusation)</span>
          <button type="button" className={`${btnPrimary} ml-auto`} onClick={() => void runVerify()} disabled={verifying}>
            <ShieldCheck aria-hidden className="size-4" />{verifying ? 'Recomputing hashes and signatures…' : 'Verify chain integrity'}
          </button>
        </div>
        {verifyError && <ErrorBanner message={verifyError} onRetry={runVerify} />}
        {verify && (
          <div role="status" className={`rounded-md border p-3 ${verify.valid ? 'border-ok' : 'border-bad'}`}>
            {verify.valid
              ? <p>Recomputed <strong>{verify.entries_checked}</strong> SHA-256 hashes, checked every previous-hash link and Ed25519 signature{verify.finalised ? ' and the signed final root' : ''}: all valid. ({time(verify.verified_at!)})</p>
              : <ul className="list-inside list-disc text-bad">{verify.errors.map((e, i) => <li key={i}>{e.seq ? `Entry #${e.seq}: ` : ''}{e.reason}</li>)}</ul>}
          </div>
        )}
        <dl className="space-y-2">
          {integ.root_hash && <Hash label={detail.final_root_hash ? 'Final root hash (signed at submission)' : 'Current chain head'} value={integ.root_hash} />}
          {detail.dictionary_hash && <Hash label="Frozen dictionary hash (audit entry #1)" value={detail.dictionary_hash} />}
          {verify?.public_key && <Hash label="Ed25519 public key" value={verify.public_key} />}
        </dl>
      </Section>

      {detail.status === 'in_progress' && detail.remaining_seconds === 0 && (
        <Section id="time-over" title="Time is over" description="The candidate's browser has not submitted the exam. Their saved answers can be submitted from here.">
          {submitError && <ErrorBanner message={submitError} />}
          <button type="button" className={btnPrimary} onClick={() => void submitForCandidate()} disabled={submitting}>
            {submitting ? 'Submitting…' : "Submit on the candidate's behalf"}
          </button>
        </Section>
      )}

      {detail.status === 'submitted' && (
        <Section id="docs" title="Documents">
          <div className="flex flex-wrap gap-3">
            <DownloadPdf path={`/invigilator/sessions/${sid}/documents/audit-certificate.pdf`} label="Download audit certificate (PDF)" filename={`audit-certificate-${sid.slice(0, 8)}.pdf`} />
            <DownloadPdf path={`/invigilator/sessions/${sid}/documents/answer-script.pdf`} label="Download answer script (PDF)" filename={`answer-script-${sid.slice(0, 8)}.pdf`} />
          </div>
        </Section>
      )}

      {detail.questions && (
        <Section id="answers" title="Answers" description="The candidate's private scratchpad is never shown here.">
          {detail.questions.map((q) => (
            <div key={q.id} className="rounded-md border border-line p-3">
              <p className="font-semibold">Question {q.number} · {q.type} · {q.marks} marks {q.marked_for_review && <Badge tone="neutral">REVIEW</Badge>}</p>
              {q.content ? <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-sm">{q.content}</pre> : <p className="mt-1 text-muted">Not attempted.</p>}
            </div>
          ))}
        </Section>
      )}

      <Section id="feed" title={`Live audit feed (${events.length})`} description="Updates every 3 seconds. Newest first.">
        {events.length === 0 ? <p className="text-muted">No events yet.</p> : (
          <ol className="space-y-2" aria-label="Audit events, newest first">
            {[...events].reverse().map((e) => <EventRow key={e.seq} e={e} />)}
          </ol>
        )}
      </Section>
    </div>
  )
}

function EventRow({ e }: { e: AuditEvent }) {
  const p = e.payload as Record<string, string | undefined>
  const policy = e.event_type === 'POLICY_TRIGGER'
  const meta = [p.mode, p.router && `via ${p.router}`, p.tool, p.category && `category: ${p.category}`, p.question_id].filter(Boolean).join(' · ')
  return (
    <li className={`rounded-md border p-3 ${policy ? 'border-warn' : 'border-line'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm text-muted">#{e.seq}</span>
        <span className="font-mono text-sm">{time(e.timestamp)}</span>
        <Badge tone={policy ? 'warn' : e.event_type.startsWith('COMMAND_') ? 'neutral' : 'ok'}>{e.event_type.replace('_', ' ')}</Badge>
        <span className="text-sm text-muted">{meta}</span>
        <span className="ml-auto font-mono text-xs text-muted" title="Entry hash">{e.entry_hash.slice(0, 12)}…</span>
      </div>
      {p.transcript && <p className="mt-1 text-sm"><span className="text-muted">Heard: </span>“{p.transcript}”</p>}
      {p.scratchpad_text && <p className="mt-1 text-sm text-muted">{p.scratchpad_text}</p>}
      {p.diff && (
        <pre className="mt-2 overflow-x-auto rounded bg-bg p-2 font-mono text-xs">
          {String(p.diff).split('\n').filter((l) => !/^(---|\+\+\+|@@)/.test(l)).map((l, i) => (
            <div key={i} className={l.startsWith('+') ? 'text-ok' : l.startsWith('-') ? 'text-bad' : ''}>{l}</div>
          ))}
        </pre>
      )}
    </li>
  )
}
