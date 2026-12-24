import { Lock, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { VoiceCheck } from '../components/VoiceCheck'
import { Badge, btnPrimary, btnSecondary, ErrorBanner, Field, Hash, inputCls, Loading, Notice, Section, SessionLoadError, Steps } from '../components/ui'
import { announce, applySettings } from '../lib/a11y'
import { api } from '../lib/api'
import { normaliseTerm, termError } from '../lib/rules'
import type { AuditEntry, DictTerm, ExamSession, McpStatus } from '../lib/types'

const SOURCE_LABEL: Record<DictTerm['source'], string> = { syllabus: 'Syllabus', wispr_mcp: 'Wispr MCP', invigilator: 'Invigilator' }

export function DictionaryPage() {
  const { sid = '' } = useParams()
  const [session, setSession] = useState<ExamSession | null>(null)
  const [terms, setTerms] = useState<DictTerm[]>([])
  const [mcp, setMcp] = useState<McpStatus | null>(null)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const s = await api<ExamSession>(`/sessions/${sid}`)
      applySettings(s.settings)
      setSession(s)
      if (s.status === 'setup') {
        setTerms(await api<DictTerm[]>(`/sessions/${sid}/dictionary/candidates`))
        api<McpStatus>('/integrations/wispr-mcp/status').then(setMcp, (e: Error) => setMcp({ state: 'ERROR', detail: e.message }))
      } else {
        setAudit(await api<AuditEntry[]>(`/sessions/${sid}/audit`))
      }
    } catch (e) { setLoadError((e as Error).message) }
  }, [sid])
  useEffect(() => { void load() }, [load])

  if (loadError) return <SessionLoadError message={loadError} onRetry={load} />
  if (!session) return <Loading label="Loading exam session…" />
  if (session.status !== 'setup') return <Frozen session={session} entry={audit[0]} />

  return (
    <Review sid={sid} session={session} terms={terms} setTerms={setTerms} mcp={mcp}
      onFrozen={async (s) => { setSession(s); setAudit(await api<AuditEntry[]>(`/sessions/${sid}/audit`)) }} />
  )
}

interface ReviewProps {
  sid: string; session: ExamSession; terms: DictTerm[]; mcp: McpStatus | null
  setTerms: React.Dispatch<React.SetStateAction<DictTerm[]>>; onFrozen: (s: ExamSession) => void
}

function Review({ sid, session, terms, setTerms, mcp, onFrozen }: ReviewProps) {
  const [newTerm, setNewTerm] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [query, setQuery] = useState('glossary')
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<string | null>(null)
  const [passcode, setPasscode] = useState('')
  const [freezing, setFreezing] = useState(false)
  const [freezeError, setFreezeError] = useState<string | null>(null)

  const has = (t: string) => terms.some((x) => x.term.toLowerCase() === normaliseTerm(t).toLowerCase())

  function add(e: React.FormEvent) {
    e.preventDefault()
    const err = termError(newTerm) ?? (has(newTerm) ? 'That term is already in the list.' : null)
    setAddError(err)
    if (err) { announce(err); return }
    const t = normaliseTerm(newTerm)
    setTerms((p) => [...p, { term: t, source: 'invigilator' }]); setNewTerm(''); announce(`Added ${t}`)
  }

  function remove(term: string) {
    setTerms((p) => p.filter((x) => x.term !== term)); announce(`Removed ${term}`)
  }

  async function importMcp() {
    setImporting(true); setImportMsg(null)
    try {
      const got = await api<DictTerm[]>(`/sessions/${sid}/dictionary/mcp-import`, { body: { query, invigilator_passcode: passcode } })
      const fresh = got.filter((g) => !has(g.term))
      setTerms((p) => [...p, ...fresh])
      const msg = `Imported ${fresh.length} new term${fresh.length === 1 ? '' : 's'} from Wispr Flow for review.`
      setImportMsg(msg); announce(msg)
    } catch (e) { setImportMsg((e as Error).message); announce((e as Error).message) } finally { setImporting(false) }
  }

  async function freeze(e: React.FormEvent) {
    e.preventDefault()
    if (freezing) return
    setFreezing(true); setFreezeError(null)
    try {
      const s = await api<ExamSession>(`/sessions/${sid}/dictionary/freeze`, { body: { terms, invigilator_passcode: passcode } })
      announce(`Dictionary frozen with ${s.dictionary?.length} terms. Audit entry 1 signed.`)
      onFrozen(s)
    } catch (err) {
      setFreezeError((err as Error).message); announce(`Error: ${(err as Error).message}`)
    } finally { setFreezing(false); setPasscode('') }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Approved dictionary</h1>
        <Steps current={2} />
        <p className="text-muted">{session.candidate_name}, {session.exam_id}. Only single domain terms are allowed: no sentences, definitions or formulas. These terms help speech recognition spell technical words; they never supply answers.</p>
      </div>

      <Section id="mcp" title="Wispr Flow MCP glossary (optional, pre-exam only)">
        {!mcp ? <Loading label="Checking Wispr Flow MCP connection…" /> : mcp.state === 'CONNECTED' ? (
          <>
            <p><Badge tone="ok">CONNECTED</Badge> <span className="ml-2 text-sm">{mcp.detail}</span></p>
            <p className="text-sm text-muted">Reads the invigilator's Wispr Flow scratchpad notes matching the search and extracts single terms only, so it needs the approval passcode (entered under Invigilator approval). Every imported term still needs approval below.</p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Search scratchpad notes for" htmlFor="mcp-q">
                <input id="mcp-q" className={inputCls} maxLength={80} value={query} onChange={(e) => setQuery(e.target.value)} />
              </Field>
              <button type="button" className={btnSecondary} onClick={importMcp} disabled={importing || !query.trim() || !passcode}>
                {importing ? 'Importing from Wispr Flow…' : 'Import terms'}
              </button>
            </div>
            {importMsg && <p role="status" className="text-sm">{importMsg}</p>}
          </>
        ) : (
          <Notice tone="warn">
            <p><Badge tone={mcp.state === 'ERROR' ? 'bad' : 'warn'}>{mcp.state === 'ERROR' ? 'ERROR' : 'FALLBACK'}</Badge> <span className="ml-2">{mcp.detail}</span></p>
            <p className="mt-1">Fallback in use: the pre-loaded syllabus term list below.</p>
          </Notice>
        )}
      </Section>

      <Section id="terms" title={`Terms for approval (${terms.length})`}>
        <form onSubmit={add} className="flex flex-wrap items-start gap-2" noValidate>
          <div className="min-w-60 flex-1">
            <label htmlFor="new-term" className="sr-only">New term</label>
            <input id="new-term" className={inputCls} placeholder="Add a term, e.g. Master theorem" value={newTerm} maxLength={80}
              onChange={(e) => { setNewTerm(e.target.value); setAddError(null) }} aria-invalid={!!addError} aria-describedby={addError ? 'new-term-err' : undefined} />
            {addError && <p id="new-term-err" className="mt-1 text-sm text-bad">{addError}</p>}
          </div>
          <button type="submit" className={btnSecondary}><Plus aria-hidden className="size-4" />Add term</button>
        </form>
        {terms.length === 0 ? <p className="text-muted">No terms yet. Add at least one term to freeze the dictionary.</p> : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Terms awaiting approval">
            {terms.map((t) => (
              <li key={t.term} className="flex items-center justify-between gap-2 rounded border border-line bg-bg px-3 py-1.5">
                <span>{t.term} <span className="text-xs text-muted">· {SOURCE_LABEL[t.source]}</span></span>
                <button type="button" className="rounded p-1 text-muted hover:text-bad" onClick={() => remove(t.term)} aria-label={`Remove ${t.term}`}>
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="freeze" title="Invigilator approval" description="Freezing is permanent for this session. The final list and the exam time become Audit Entry #1 of the signed chain.">
        <form onSubmit={freeze} className="space-y-3">
          <p>Check the exam time entered during setup: <strong>{session.total_minutes} minutes</strong> ({session.duration_minutes} + {session.total_minutes - session.duration_minutes} compensatory).</p>
          <Field label="Approval passcode" htmlFor="passcode" hint="Not the dashboard passcode: the candidate can read what is typed on this screen.">
            <input id="passcode" type="password" className={`${inputCls} max-w-xs`} autoComplete="one-time-code" required maxLength={128}
              value={passcode} onChange={(e) => setPasscode(e.target.value)} aria-describedby="passcode-hint" />
          </Field>
          {freezeError && <ErrorBanner message={freezeError} />}
          <button type="submit" className={btnPrimary} disabled={freezing || terms.length === 0 || !passcode}>
            <Lock aria-hidden className="size-4" />{freezing ? 'Signing and freezing…' : `Approve & freeze ${terms.length} terms`}
          </button>
        </form>
      </Section>
    </div>
  )
}

function Frozen({ session, entry }: { session: ExamSession; entry?: AuditEntry }) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Dictionary frozen</h1>
        <Steps current={3} />
      </div>
      <Notice tone="ok">
        <p><Badge tone="ok">VERIFIED</Badge> <span className="ml-2">{session.dictionary?.length} terms approved by the invigilator and committed as Audit Entry #1.</span></p>
      </Notice>
      <Section id="summary" title="Session">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-xs uppercase tracking-wide text-muted">Candidate</dt><dd>{session.candidate_name}{session.udid && ` · ${session.udid}`}{session.udid_simulated && ' (SIMULATED UDID)'}</dd></div>
          <div><dt className="text-xs uppercase tracking-wide text-muted">Exam time</dt><dd>{session.total_minutes} min ({session.duration_minutes} + {session.total_minutes - session.duration_minutes} compensatory)</dd></div>
          <Hash label="Dictionary SHA-256" value={session.dictionary_hash ?? ''} />
          <div><dt className="text-xs uppercase tracking-wide text-muted">Frozen at</dt><dd className="font-mono text-sm">{session.dictionary_frozen_at}</dd></div>
        </dl>
      </Section>
      {entry ? (
        <Section id="entry1" title={`Audit Entry #${entry.seq} — ${entry.event_type}`}>
          <dl className="space-y-3">
            <Hash label="Previous hash (session genesis)" value={entry.prev_hash} />
            <Hash label="Entry hash (SHA-256)" value={entry.entry_hash} />
            <Hash label="Ed25519 signature" value={entry.signature} />
            <Hash label="Timestamp" value={entry.timestamp} />
          </dl>
        </Section>
      ) : <Loading label="Loading audit entry…" />}
      <VoiceCheck sid={session.id} />
      <Link to={`/exam/${session.id}`} className={btnPrimary}>{session.status === 'frozen' ? 'Go to exam console' : 'Return to exam console'}</Link>
      <Section id="frozen-terms" title="Frozen terms">
        <p className="leading-relaxed">{session.dictionary?.map((t) => t.term).join(' · ')}</p>
      </Section>
    </div>
  )
}
